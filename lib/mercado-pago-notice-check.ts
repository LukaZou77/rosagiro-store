import "server-only";

import { prisma } from "@/lib/db";
import type { MercadoPagoMode } from "@/lib/payments";

type Detail = Record<string, unknown>;
type Outcome = "PROVIDER_ERROR" | "INCOMPLETE" | "EXTERNAL" | "REVIEW" | "UNRESOLVED";
type Config = { mode: MercadoPagoMode; publicUrl: string; accessToken: string };

export function mpId(value: unknown): string | null {
  if (typeof value !== "string" && !(typeof value === "number" && Number.isSafeInteger(value))) return null;
  return /^[1-9]\d{0,29}$/.test(String(value)) ? String(value) : null;
}

export function missingPaymentField(details: Detail | null) {
  if (!details || typeof details.status !== "string" || !details.status.trim()) return "MISSING_STATUS";
  if (typeof details.transaction_amount !== "number" || !Number.isFinite(details.transaction_amount)) return "MISSING_AMOUNT";
  if (typeof details.external_reference !== "string" || !details.external_reference.trim()) return "MISSING_REFERENCE";
  return null;
}

// Only authenticated provider data can establish a different payee. The webhook
// body (including user_id) is not an authorization source. A reference, local
// record or explicit RG callback URL always keeps the event in the review path.
export async function investigatePayee(details: Detail, paymentId: string, config: Config) {
  const collector = mpId(details.collector_id);
  if (config.mode !== "mercado_pago_live" || !collector || details.live_mode !== true ||
      mpId(details.id) !== paymentId || details.currency_id !== "BRL") return "UNKNOWN";
  const linked = await prisma.payment.findUnique({ where: { providerPaymentId: paymentId }, select: { id: true } });
  const metadata = details.metadata;
  const hasReference = details.external_reference != null && details.external_reference !== "";
  const hasOrderMetadata = metadata != null && (typeof metadata !== "object" || Array.isArray(metadata) ||
    "order_number" in metadata || "orderNumber" in metadata || "order_id" in metadata);
  const callback = details.notification_url;
  const hasCallback = callback != null && callback !== "";
  const response = await fetch("https://api.mercadopago.com/users/me", {
    method: "GET", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(3500),
    headers: { Authorization: "Bearer " + config.accessToken }
  });
  if (!response.ok) return "UNKNOWN";
  const self = mpId((await response.json())?.id);
  if (!self) return "UNKNOWN";
  if (collector === self) return "MERCHANT";
  if (linked || hasReference || hasOrderMetadata || hasCallback) return "CONFLICT";
  const localIssue = await prisma.paymentReviewIssue.findFirst({
    where: { providerPaymentId: paymentId }, select: { id: true }
  });
  if (localIssue) return "CONFLICT";
  // Corroborate the account against an independent, captured RG receipt. If
  // credentials have been changed, ambiguous payments must never be dismissed.
  return await matchesPaidCollector(self) ? "EXTERNAL" : "UNKNOWN";
}

export async function matchesPaidCollector(collector: string | null) {
  if (!collector) return null;
  const [verified] = await prisma.$queryRaw<{ present: boolean | null }[]>`
    SELECT CASE WHEN COUNT(DISTINCT p."providerPayload"->>'collector_id') = 1
       THEN MIN(p."providerPayload"->>'collector_id') = ${collector} ELSE NULL END AS present
      FROM "Payment" p JOIN "Order" o ON o.id = p."orderId"
      WHERE p.provider = 'MERCADO_PAGO' AND p.status = 'PAID' AND p."paidAt" IS NOT NULL
        AND p."providerPayload"->>'id' = p."providerPaymentId"
        AND p."providerPayload"->>'live_mode' = 'true' AND p."providerPayload"->>'captured' = 'true'
        AND p."providerPayload"->>'external_reference' = o."orderNumber"`;
  return verified?.present ?? null;
}

export function canClassifyExternal(details: Detail) {
  return missingPaymentField(details) === "MISSING_REFERENCE" &&
    typeof details.transaction_amount === "number" && details.transaction_amount >= 0 &&
    ["approved", "rejected", "cancelled", "refunded", "charged_back", "pending", "authorized", "in_process", "in_mediation"]
      .includes(String(details.status));
}

export async function externalReceipt(details: Detail, paymentId: string, config: Config) {
  if (!canClassifyExternal(details)) return false;
  return (await investigatePayee(details, paymentId, config)) === "EXTERNAL";
}

// Atomic insertion plus an independent first-alert claim. No check row is
// consulted for deduplicating a delivery or for approving a payment.
export async function recordNoticeCheck(paymentId: string, outcome: Outcome, reason: string) {
  const table = prisma.mercadoPagoNoticeCheck;
  const checkedAt = new Date();
  await table.upsert({
    where: { paymentId },
    create: { paymentId, outcome, reason, checkedAt, occurrences: 1 },
    update: { outcome, reason, checkedAt, occurrences: { increment: 1 } }
  });
  if (outcome === "EXTERNAL") return;
  const claim = await table.updateMany({
    where: { paymentId, alertedAt: null, outcome: { notIn: ["EXTERNAL", "RESOLVED"] } },
    data: { alertedAt: new Date() }
  });
  if (claim.count === 1) console.warn("mp.webhook.incident", outcome, reason);
}

export async function reportNotice(paymentId: string, outcome: Exclude<Outcome, "EXTERNAL">, reason: string) {
  try {
    await recordNoticeCheck(paymentId, outcome, reason);
  } catch {
    // Failure to write the operational ledger must not change settlement or
    // consume a retry. Surface monitoring failure separately, without PII.
    console.error("mp.webhook.diagnostics_unavailable");
  }
}

export async function noteRecovery(paymentId: string, reason: string) {
  try {
    await prisma.mercadoPagoNoticeCheck.updateMany({
      where: { paymentId, outcome: { in: ["PROVIDER_ERROR", "INCOMPLETE", "UNRESOLVED", "EXTERNAL", "QUEUED"] } },
      data: { outcome: "RESOLVED", reason, checkedAt: new Date() }
    });
  } catch {
    console.error("mp.webhook.diagnostics_unavailable");
  }
}
