// Money is always represented in integer BRL cents. A payment approval and a
// refund approval are separate facts. Never infer the latter from order status.
export type RefundIdentity = {
  orderNumber: string;
  providerPaymentId: string;
  collectorId: string;
  paidCents: number;
};

type Entry = { id: string; cents: number; status: string; createdAt: string | null };
export type VerifiedRefund = {
  state: "FULL" | "PARTIAL" | "PROCESSING" | "DISPUTE" | "NONE";
  refundedCents: number;
  pendingCents: number;
  refunds: Entry[];
};
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

function id(value: unknown) {
  return (typeof value === "string" || Number.isSafeInteger(value)) && /^[1-9]\d{0,29}$/.test(String(value))
    ? String(value) : null;
}

function money(value: unknown) {
  if (typeof value !== "number" || value < 0) return null;
  const n = Math.round(value * 100);
  return Number.isSafeInteger(n) && n <= 2147483647 && Math.abs(n - value * 100) < 0.000001 ? n : null;
}

const pending = new Set(["pending", "in_process", "authorized"]);
const unsuccessful = new Set(["rejected", "cancelled", "canceled"]);

export function refundIdentityMatches(d: unknown, expected: RefundIdentity): d is Record<string, unknown> {
  return record(d) && d.live_mode === true && d.currency_id === "BRL" && d.operation_type === "regular_payment" &&
    id(d.id) === expected.providerPaymentId && id(d.collector_id) === expected.collectorId &&
    /^RG-[A-Z0-9-]{1,60}$/.test(expected.orderNumber) && d.external_reference === expected.orderNumber &&
    (d.metadata == null || (record(d.metadata) &&
      (d.metadata.order_number === undefined || d.metadata.order_number === expected.orderNumber))) &&
    expected.paidCents > 0 && money(d.transaction_amount) === expected.paidCents;
}

// Consume the complete authenticated refund list, not a delta from a webhook.
// Repeated identical ids count once. Conflicting copies block publication.
export function readRefundEvidence(expected: RefundIdentity, payment: unknown, list: unknown): VerifiedRefund | null {
  if (!refundIdentityMatches(payment, expected) || !Array.isArray(list)) return null;
  const dispute = payment.status === "in_mediation" || payment.status === "charged_back";
  if (!dispute && payment.status !== "approved" && payment.status !== "refunded") return null;

  const items = new Map<string, Entry>();
  for (const r of list) {
    if (!record(r) || id(r.payment_id) !== expected.providerPaymentId ||
        (r.currency_id != null && r.currency_id !== "BRL")) return null;
    const key = id(r.id);
    const cents = money(r.amount);
    const status = r.status;
    if (!key || !cents || cents > expected.paidCents || typeof status !== "string" ||
        (status !== "approved" && !pending.has(status) && !unsuccessful.has(status))) return null;
    const prior = items.get(key);
    if (prior && (prior.cents !== cents || prior.status !== status)) return null;
    const createdAt = typeof r.date_created === "string" && Number.isFinite(Date.parse(r.date_created))
      ? new Date(r.date_created).toISOString() : null;
    items.set(key, { id: key, cents, status, createdAt });
  }
  const refunds = [...items.values()];
  const refundedCents = refunds.reduce((total, row) => total + (row.status === "approved" ? row.cents : 0), 0);
  const pendingCents = refunds.reduce((total, row) => total + (pending.has(row.status) ? row.cents : 0), 0);
  if (refundedCents + pendingCents > expected.paidCents ||
      money(payment.transaction_amount_refunded) !== refundedCents) return null;

  // Embedded evidence can omit hidden entries, but must never contradict the full list.
  if (payment.refunds != null) {
    if (!Array.isArray(payment.refunds)) return null;
    for (const r of payment.refunds) {
      if (!record(r)) return null;
      const row = items.get(id(r.id) ?? "");
      if (!row || (r.payment_id != null && id(r.payment_id) !== expected.providerPaymentId) ||
          (r.amount != null && money(r.amount) !== row.cents) ||
          (r.status != null && r.status !== row.status)) return null;
    }
  }
  const full = refundedCents === expected.paidCents;
  if (!dispute && ((payment.status === "refunded") !== full ||
      (payment.status_detail === "partially_refunded" && (!refundedCents || full)))) return null;
  const state = dispute ? "DISPUTE" : full ? "FULL" : pendingCents ? "PROCESSING" : refundedCents ? "PARTIAL" : "NONE";
  return { state, refundedCents, pendingCents, refunds };
}

export function preservesConfirmedRefunds(
  prior: { refundedCents: number; refunds: unknown }, result: VerifiedRefund
) {
  if (prior.refundedCents > result.refundedCents) return false;
  if (!prior.refundedCents) return true;
  if (!Array.isArray(prior.refunds)) return false;
  const approved = new Map(result.refunds.filter(row => row.status === "approved").map(row => [row.id, row.cents]));
  return prior.refunds.every(row => record(row) && (row.status !== "approved" || approved.get(row.id as string) === row.cents));
}
