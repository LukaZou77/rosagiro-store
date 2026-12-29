import "server-only";

import { prisma } from "@/lib/db";
import { mercadoPagoConfig } from "@/lib/mercado-pago";
import { canClassifyExternal, investigatePayee, isZeroCardValidation, matchesPaidCollector, missingPaymentField, mpId } from "@/lib/mercado-pago-notice-check";
import type { Prisma } from "@/src/generated/prisma/client";

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const safeCode = (value: unknown) => typeof value === "string" && /^[a-z_]{1,48}$/.test(value) ? value : null;
const cents = (value: unknown) => {
  if (typeof value !== "number" || value < 0) return null;
  const n = Math.round(value * 100);
  return Number.isSafeInteger(n) && Math.abs(value * 100 - n) < 0.000001 ? n : null;
};
const time = (value: unknown) => typeof value === "string" && Number.isFinite(Date.parse(value))
  ? new Date(value).toISOString() : null;

// Only explicitly queued, previously signed IDs are eligible. No customer-
// accessible input. This worker can write operational diagnostics only.
async function readEvidence(paymentId: string, signal: AbortSignal) {
  const config = mercadoPagoConfig();
  if (config.mode !== "mercado_pago_live" || !mpId(paymentId)) throw new Error("invalid mode or id");
  const event = await prisma.paymentWebhookEvent.findFirst({
    where: { provider: "MERCADO_PAGO", eventType: "payment", dataId: paymentId, signatureValid: true },
    select: { id: true }
  });
  if (!event) throw new Error("missing verified event");

  const get = async (resource: "" | "/refunds") => {
    const res = await fetch("https://api.mercadopago.com/v1/payments/" + paymentId + resource, {
      method: "GET", cache: "no-store", redirect: "error", signal,
      headers: { Authorization: "Bearer " + config.accessToken }
    });
    if (!res.ok) throw new Error("provider lookup failed");
    return await res.json() as unknown;
  };
  const d = await get("");
  if (!isObject(d) || mpId(d.id) !== paymentId || d.live_mode !== true || !safeCode(d.status)) {
    throw new Error("unverified payment response");
  }

  const local = await prisma.payment.findUnique({
    where: { providerPaymentId: paymentId },
    select: { provider: true, amountCents: true, order: { select: { orderNumber: true, totalCents: true } } }
  });
  const sameOrder = !!local && local.provider === "MERCADO_PAGO" && local.order.orderNumber === d.external_reference &&
    d.currency_id === "BRL" && cents(d.transaction_amount) === local.amountCents && local.amountCents === local.order.totalCents;
  const payee = await investigatePayee(d, paymentId, config).catch(() => "UNKNOWN");
  const collector = mpId(d.collector_id);
  const matchesPrior = await matchesPaidCollector(collector);
  const field = missingPaymentField(d);
  const evidence = {
    status: safeCode(d.status), detail: safeCode(d.status_detail), operation: safeCode(d.operation_type),
    method: safeCode(d.payment_method_id), type: safeCode(d.payment_type_id), field, payee, sameOrder, linked: !!local,
    hasReference: !!d.external_reference, hasCollector: !!collector, matchesPaidCollector: matchesPrior,
    hasOrderMetadata: isObject(d.metadata) && ("order_number" in d.metadata || "order_id" in d.metadata),
    hasCallback: !!d.notification_url, rgCallback: d.notification_url === config.publicUrl + "/api/webhooks/mercado-pago",
    brl: d.currency_id === "BRL", captured: d.captured === true,
    approvedAt: time(d.date_approved), lastChanged: time(d.date_last_updated)
  };
  const review = !local && await prisma.paymentReviewIssue.findFirst({
    where: { providerPaymentId: paymentId }, select: { id: true }
  });
  const original = {
    ...evidence, refundedCents: cents(d.transaction_amount_refunded),
    ...(d.operation_type === "card_validation" ? { amountCents: cents(d.transaction_amount) } : {}),
    embeddedRefundCount: Array.isArray(d.refunds) ? d.refunds.length : null
  };
  if (!local && !review && isZeroCardValidation(d, paymentId, config.mode)) return {
    external: false, validation: true,
    summary: { ...original, refundLookup: "NO_LOCAL_LINK" }
  };
  if (!local && !review && payee !== "MERCHANT") return {
    external: payee === "EXTERNAL" && canClassifyExternal(d),
    summary: { ...original, refundLookup: "NO_LOCAL_LINK" }
  };

  // Cross-check the authoritative refund list, not just the original receipt.
  const refunds = await get("/refunds").catch(() => null);
  if (!Array.isArray(refunds) || !refunds.every(item => isObject(item) &&
      mpId(item.payment_id) === paymentId && cents(item.amount) !== null && safeCode(item.status))) {
    return { external: false, retry: true, summary: { ...original, refundLookup: "UNVERIFIED" } };
  }
  return { external: false, summary: {
    ...original, amountCents: cents(d.transaction_amount), refundLookup: "CHECKED",
    refunds: refunds.map(item => ({ status: safeCode(item.status), cents: cents(item.amount), at: time(item.date_created) }))
  } };
}

export async function auditQueuedNotices() {
  const table = prisma.mercadoPagoNoticeCheck;
  const stale = new Date(Date.now() - 10 * 60_000);
  const eligible = { OR: [{ auditStatus: "QUEUED" }, { auditStatus: "RUNNING", auditAt: { lt: stale } }] };
  const rows = await table.findMany({
    where: eligible, take: 4, orderBy: { createdAt: "asc" },
    select: { paymentId: true, auditAttempts: true }
  });
  if (!rows.length) return;
  const signal = AbortSignal.timeout(12000);
  await Promise.allSettled(rows.map(async ({ paymentId, auditAttempts }) => {
    if (auditAttempts >= 3) {
      await table.updateMany({ where: { ...eligible, paymentId, auditAttempts }, data: { auditStatus: "FAILED" } });
      return;
    }
    const claim = await table.updateMany({
      where: { ...eligible, paymentId, auditAttempts },
      data: { auditStatus: "RUNNING", auditAt: new Date(), auditAttempts: { increment: 1 } }
    });
    if (!claim.count) return;
    const where = { paymentId, auditStatus: "RUNNING", auditAttempts: auditAttempts + 1 };
    try {
      const evidence = await readEvidence(paymentId, signal);
      const checked = new Date();
      const auditStatus = evidence.retry ? (auditAttempts >= 2 ? "FAILED" : "QUEUED") : "DONE";
      await prisma.$transaction(async tx => {
        const result = await tx.mercadoPagoNoticeCheck.updateMany({
          where, data: { auditStatus, auditAt: checked, auditSummary: evidence.summary as Prisma.InputJsonValue }
        });
        // A newer live delivery always wins over this historical observation.
        if (result.count && !evidence.retry) await tx.mercadoPagoNoticeCheck.updateMany({
          where: { paymentId, outcome: "QUEUED" },
          data: evidence.validation
            ? { outcome: "CARD_VALIDATION", reason: "ZERO_DOLLAR_AUTH", checkedAt: checked }
            : evidence.external
              ? { outcome: "EXTERNAL", reason: "OTHER_COLLECTOR", checkedAt: checked }
              : { outcome: "REVIEW", reason: "CHECK_DETAILS", checkedAt: checked }
        });
      });
    } catch {
      await table.updateMany({ where, data: { auditStatus: auditAttempts >= 2 ? "FAILED" : "QUEUED", auditAt: new Date() } });
      console.warn("mp.audit.incomplete");
    }
  }));
}
