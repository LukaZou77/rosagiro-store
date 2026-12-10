import "server-only";
import { prisma } from "@/lib/db";
import { isPaymentConfirmed, type MercadoPagoMode } from "@/lib/payments";
import type { PaymentReviewIssueKind } from "@/src/generated/prisma/client";

type ReviewOrder = {
  id: string;
  orderNumber: string;
  status: string;
  totalCents: number;
  payment: {
    provider: string;
    status: string;
    paidAt: Date | null;
    providerStatus: string | null;
    providerPaymentId: string | null;
  } | null;
};

export type ReviewPaymentIdentity = { paymentId: string; mode: MercadoPagoMode };
type ReviewOutcome = "observed" | "verification_review" | "settlement_blocked";

export async function recordPaymentReviewIssues(
  order: ReviewOrder,
  details: Record<string, unknown>,
  identity: ReviewPaymentIdentity,
  outcome: ReviewOutcome = "observed"
) {
  const payment = order.payment;
  if (!payment || payment.provider !== "MERCADO_PAGO" ||
      !/^RG-[A-Z0-9-]{1,60}$/.test(order.orderNumber) || details.external_reference !== order.orderNumber ||
      !/^[1-9]\d{0,29}$/.test(identity.paymentId) ||
      !(typeof details.id === "string" || (typeof details.id === "number" && Number.isSafeInteger(details.id))) ||
      String(details.id) !== identity.paymentId || details.currency_id !== "BRL" ||
      details.live_mode !== (identity.mode === "mercado_pago_live")) return;

  const providerStatus = typeof details.status === "string" && /^[a-z_]{1,40}$/.test(details.status) ? details.status : null;
  const rawCents = typeof details.transaction_amount === "number" ? details.transaction_amount * 100 : NaN;
  const cents = Math.round(rawCents);
  const observedCents = Number.isSafeInteger(cents) && cents >= 0 && cents <= 2147483647 &&
    Math.abs(rawCents - cents) <= 0.000001 ? cents : null;
  const issues: PaymentReviewIssueKind[] = [];
  if (observedCents !== null && observedCents !== order.totalCents) issues.push("AMOUNT_MISMATCH");
  const refunded = typeof details.transaction_amount_refunded === "number" && details.transaction_amount_refunded > 0;
  if (providerStatus === "charged_back" || providerStatus === "refunded" || providerStatus === "in_mediation" ||
      refunded || (Array.isArray(details.refunds) && details.refunds.length > 0)) issues.push("PAYMENT_DISPUTE");

  if (providerStatus === "approved") {
    if (order.status === "CANCELED") issues.push("CANCELED_APPROVAL");
    if (isPaymentConfirmed(payment.status, payment.paidAt, payment.providerStatus) && payment.providerPaymentId &&
        payment.providerPaymentId !== identity.paymentId) issues.push("MULTIPLE_APPROVALS");
    if (issues.length === 0 && outcome !== "observed") issues.push("SETTLEMENT_BLOCKED");
  }

  for (const kind of issues) {
    const key = { orderId: order.id, kind, providerPaymentId: identity.paymentId };
    // Keep the evidence that opened this issue. A later notification can report a different state.
    await prisma.paymentReviewIssue.upsert({
      where: { orderId_kind_providerPaymentId: key },
      create: { ...key, expectedCents: order.totalCents, observedCents, providerStatus },
      update: { lastSeenAt: new Date() }
    });
  }
}
