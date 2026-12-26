import "server-only";

import { createHash } from "node:crypto";
import { prisma } from "@/lib/db";
import { freightTotalSelect, hasConsistentFreightTotal } from "@/lib/freight-policy";
import { lookupMercadoPagoCheckout } from "@/lib/mercado-pago-recovery-lookup";
import type { Prisma } from "@/src/generated/prisma/client";

const minute = 60_000;
const interval = 15 * minute;
const batchSize = 8;
const poolSize = 4 * batchSize;
const startBudget = 30_000;
const failed = ["rejected", "cancelled", "canceled"];
const processing = ["pending", "in_process", "authorized"];
const preferences = ["preference_created", "preference_reconciled"];
const paymentId = /^[1-9]\d{0,29}$/;

const select = {
  orderNumber: true, createdAt: true, status: true, ...freightTotalSelect,
  paymentReviewIssues: { take: 1, select: { id: true } },
  payment: { select: {
    provider: true, method: true, status: true, paidAt: true, amountCents: true,
    providerPaymentId: true, providerPreferenceId: true, providerExternalReference: true,
    providerStatus: true, providerStatusDetail: true, syncError: true
  } }
} as const satisfies Prisma.OrderSelect;
type Candidate = Prisma.OrderGetPayload<{ select: typeof select }>;

// Reuse this check under the settlement lock. A different ID may supersede a
// failed attempt, never a pending one. Any review issue blocks unattended work.
export function isMercadoPagoRecheckCandidate(order: Candidate, newPaymentId?: string) {
  const age = Date.now() - order.createdAt.getTime();
  const p = order.payment;
  if (!Number.isFinite(age) || age < 5 * minute || age > 24 * 60 * minute ||
      !/^RG-[A-Z0-9-]{1,60}$/.test(order.orderNumber) || order.status !== "PENDING_PAYMENT" ||
      order.paymentReviewIssues.length || !p || p.provider !== "MERCADO_PAGO" ||
      (p.method !== "PIX" && p.method !== "CREDIT_CARD") || p.paidAt !== null ||
      p.providerExternalReference !== order.orderNumber || !Number.isSafeInteger(order.totalCents) ||
      !hasConsistentFreightTotal(order) || !p.providerStatus ||
      /refund|charged?_back|mediation|dispute/i.test(p.providerStatusDetail ?? "") ||
      (p.providerPaymentId !== null && !paymentId.test(p.providerPaymentId)) ||
      (newPaymentId !== undefined && !paymentId.test(newPaymentId))) return false;

  if (p.status === "FAILED") {
    return p.providerPaymentId !== null && failed.includes(p.providerStatus) &&
      (p.syncError === null || p.syncError === `Mercado Pago retornou ${p.providerStatus}.`);
  }
  if (p.status !== "PENDING" || p.syncError !== null) return false;
  if (p.providerPaymentId !== null) {
    return processing.includes(p.providerStatus) &&
      (newPaymentId === undefined || newPaymentId === p.providerPaymentId);
  }
  return preferences.includes(p.providerStatus) && /^[a-zA-Z0-9_-]{1,200}$/.test(p.providerPreferenceId ?? "");
}

async function dueOrders(slot: number, ages: number[]) {
  const rows = await prisma.order.findMany({
    where: {
      orderNumber: { startsWith: "RG-" }, status: "PENDING_PAYMENT",
      OR: ages.map(age => ({
        createdAt: { gt: new Date(slot - age * minute - interval), lte: new Date(slot - age * minute) }
      })),
      paymentReviewIssues: { none: {} },
      payment: { is: {
        provider: "MERCADO_PAGO", method: { in: ["PIX", "CREDIT_CARD"] }, paidAt: null,
        OR: [
          { status: "PENDING", providerStatus: { in: preferences }, providerPreferenceId: { not: null },
            providerPaymentId: null, syncError: null },
          { status: "PENDING", providerStatus: { in: processing }, providerPaymentId: { not: null }, syncError: null },
          { status: "FAILED", providerStatus: { in: failed }, providerPaymentId: { not: null } }
        ]
      } }
    },
    select, take: poolSize,
    orderBy: [{ createdAt: (slot / interval) % 2 ? "asc" : "desc" }, { id: "asc" }]
  });
  // Rotate within each bounded pool, including when the service runs out of time.
  return rows.filter(order => isMercadoPagoRecheckCandidate(order))
    .map(order => ({ order, rank: createHash("sha256").update(`${slot}:${order.orderNumber}`).digest("hex") }))
    .sort((a, b) => a.rank.localeCompare(b.rank))
    .map(row => row.order);
}

async function runBatch(slot: number) {
  const deadline = Date.now() + startBudget;
  const { mercadoPagoConfig, reconcileMercadoPagoPaymentForOrder } = await import("@/lib/mercado-pago");
  const config = mercadoPagoConfig();
  // Each creation cohort gets eight chances over one day. Anchor windows to the
  // scheduled quarter-hour, so normal cron jitter creates no gaps or overlaps.
  const [fresh, retries] = await Promise.all([
    dueOrders(slot, [5]), dueOrders(slot, [20, 50, 110, 230, 470, 950, 1410])
  ]);
  const candidates = fresh.length + retries.length;
  const result = { candidates, checked: 0, paid: 0, unchanged: 0, review: 0, errors: 0, limited: false };
  while (result.checked < batchSize && Date.now() < deadline) {
    // Reserve capacity for both new orders and retries, borrowing unused slots.
    const [primary, secondary] = result.checked % 2 ? [retries, fresh] : [fresh, retries];
    const order = primary.shift() ?? secondary.shift();
    if (!order?.payment) break;
    result.checked++;
    try {
      const { orderNumber, totalCents } = order;
      const lookup = await lookupMercadoPagoCheckout({
        orderNumber, totalCents, existingPreferenceId: order.payment.providerPreferenceId,
        accessToken: config.accessToken, mode: config.mode, publicSiteOrigin: config.publicUrl, paymentsOnly: true
      });
      if (lookup.kind === "paid") {
        if (isMercadoPagoRecheckCandidate(order, lookup.paymentId) &&
            await reconcileMercadoPagoPaymentForOrder(orderNumber, lookup.paymentId, totalCents, { approvedOnly: true }) === "paid") {
          result.paid++;
        } else result.review++;
      } else if (lookup.kind === "in_review") result.review++;
      else result.unchanged++;
    } catch {
      // A later scheduled window can retry. Never expose provider errors or identifiers.
      result.errors++;
    }
  }
  result.limited = result.checked < candidates;
  return result;
}

// Coalesce duplicate ticks within a warm instance. Cross-instance races use the
// existing row lock and idempotent settlement, never an open transaction over HTTP.
let current: { slot: number; batch: ReturnType<typeof runBatch> } | undefined;
export async function runMercadoPagoRecheck() {
  const slot = Math.floor(Date.now() / interval) * interval;
  if (current?.slot === slot) return current.batch;
  const batch = runBatch(slot);
  current = { slot, batch };
  try {
    const result = await batch;
    if (result.errors && current?.batch === batch) current = undefined;
    return result;
  } catch (error) {
    if (current?.batch === batch) current = undefined;
    throw error;
  }
}
