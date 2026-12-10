import "server-only";
import { prisma } from "@/lib/db";
import { isPaymentConfirmed, type MercadoPagoMode } from "@/lib/payments";
import type { PaymentReviewIssueKind, Prisma } from "@/src/generated/prisma/client";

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

export function isVerifiedPaymentReviewIdentity(
  order: ReviewOrder,
  details: Record<string, unknown>,
  identity: ReviewPaymentIdentity
) {
  const payment = order.payment;
  return !!payment && payment.provider === "MERCADO_PAGO" &&
    /^RG-[A-Z0-9-]{1,60}$/.test(order.orderNumber) && details.external_reference === order.orderNumber &&
    /^[1-9]\d{0,29}$/.test(identity.paymentId) &&
    (typeof details.id === "string" || (typeof details.id === "number" && Number.isSafeInteger(details.id))) &&
    String(details.id) === identity.paymentId && details.currency_id === "BRL" &&
    details.live_mode === (identity.mode === "mercado_pago_live");
}

export function hasMercadoPagoRefundEvidence(details: Record<string, unknown>) {
  return (details.status === "approved" && details.status_detail === "partially_refunded") ||
    (typeof details.transaction_amount_refunded === "number" &&
    Number.isFinite(details.transaction_amount_refunded) && details.transaction_amount_refunded > 0) ||
    (Array.isArray(details.refunds) && details.refunds.length > 0);
}

export async function recordPaymentReviewIssues(
  order: ReviewOrder,
  details: Record<string, unknown>,
  identity: ReviewPaymentIdentity,
  outcome: ReviewOutcome = "observed"
) {
  const payment = order.payment;
  if (!payment || !isVerifiedPaymentReviewIdentity(order, details, identity)) return;

  const providerStatus = typeof details.status === "string" && /^[a-z_]{1,40}$/.test(details.status) ? details.status : null;
  const rawCents = typeof details.transaction_amount === "number" ? details.transaction_amount * 100 : NaN;
  const cents = Math.round(rawCents);
  const observedCents = Number.isSafeInteger(cents) && cents >= 0 && cents <= 2147483647 &&
    Math.abs(rawCents - cents) <= 0.000001 ? cents : null;
  const issues: PaymentReviewIssueKind[] = [];
  if (observedCents !== null && observedCents !== order.totalCents) issues.push("AMOUNT_MISMATCH");
  if (providerStatus === "charged_back" || providerStatus === "refunded" || providerStatus === "in_mediation" ||
      hasMercadoPagoRefundEvidence(details)) issues.push("PAYMENT_DISPUTE");

  if (providerStatus === "approved") {
    if (order.status === "CANCELED") issues.push("CANCELED_APPROVAL");
    if (isPaymentConfirmed(payment.status, payment.paidAt, payment.providerStatus) && payment.providerPaymentId &&
        payment.providerPaymentId !== identity.paymentId) issues.push("MULTIPLE_APPROVALS");
    if (issues.length === 0 && outcome !== "observed") issues.push("SETTLEMENT_BLOCKED");
  }

  for (const kind of issues) {
    const key = { orderId: order.id, kind, providerPaymentId: identity.paymentId };
    // Keep the original amount and opening time even when subsequent events add evidence.
    const writeIssue = async (db: Pick<Prisma.TransactionClient, "paymentReviewIssue">) => {
      await db.paymentReviewIssue.upsert({
        where: { orderId_kind_providerPaymentId: key },
        create: { ...key, expectedCents: order.totalCents, observedCents, providerStatus },
        update: { lastSeenAt: new Date() }
      });
      if (kind === "PAYMENT_DISPUTE" && providerStatus) {
        // Atomic promotion prevents delayed/parallel notices from erasing a known refund.
        // An approved payment can still carry refund evidence; it never means the issue resolved.
        const progression = ["approved", "in_mediation", "charged_back", "refunded"];
        const rank = progression.indexOf(providerStatus);
        if (rank > 0) await db.paymentReviewIssue.updateMany({
          where: { ...key, OR: [{ providerStatus: null }, { providerStatus: { notIn: progression.slice(rank) } }] },
          data: { providerStatus }
        });
      }
    };
    if (kind === "PAYMENT_DISPUTE") {
      await prisma.$transaction(async tx => {
        // Share settlement's order lock: an approval cannot commit over existing adjustment evidence.
        await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${order.id} FOR UPDATE`;
        await writeIssue(tx);
      });
    } else {
      await writeIssue(prisma);
    }
  }
}
