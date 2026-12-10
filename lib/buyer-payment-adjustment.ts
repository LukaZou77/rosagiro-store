import type { Prisma } from "@/src/generated/prisma/client";
import { isPaymentConfirmed } from "@/lib/payments";

// Only the payment identity and durable adjustment evidence are needed by buyer views.
export const buyerPaymentAdjustmentSelect = {
  payment: {
    select: { provider: true, status: true, paidAt: true, providerPaymentId: true, providerStatus: true, syncError: true }
  },
  paymentReviewIssues: {
    where: { kind: "PAYMENT_DISPUTE" },
    select: { kind: true, providerPaymentId: true, providerStatus: true }
  }
} as const satisfies Prisma.OrderSelect;

type AdjustmentOrder = {
  payment: {
    provider: string;
    status: string;
    paidAt: Date | string | null;
    providerPaymentId: string | null;
    providerStatus: string | null;
    syncError?: string | null;
  } | null;
  paymentReviewIssues?: ReadonlyArray<{
    kind: string;
    providerPaymentId: string;
    providerStatus: string | null;
  }>;
};

export type BuyerPaymentAdjustment = {
  kind: "refunded" | "refund_recorded" | "dispute";
  label: string;
  description: string;
};

/** An adjustment is a payment event, not proof of bank credit or an order fulfillment state. */
export function deriveBuyerPaymentAdjustment(order: AdjustmentOrder): BuyerPaymentAdjustment | null {
  const payment = order.payment;
  if (!payment || payment.provider !== "MERCADO_PAGO") return null;

  const statuses = new Set<string>();
  if (payment.providerStatus) statuses.add(payment.providerStatus);
  // Older settled payments retain "approved" but put the adjustment in syncError.
  const legacyStatus = /^Mercado Pago retornou (refunded|charged_back|in_mediation)\.$/.exec(payment.syncError ?? "")?.[1];
  if (legacyStatus) statuses.add(legacyStatus);

  let refundRecorded = false;
  let disputeRecorded = false;
  for (const issue of order.paymentReviewIssues ?? []) {
    // Another payment attempt must never relabel the winning payment as refunded.
    if (issue.kind !== "PAYMENT_DISPUTE") continue;
    if (!payment.providerPaymentId) {
      // An adjusted attempt may have arrived before settlement saved its identity.
      // Hold for review without attributing its refund to a winning payment.
      disputeRecorded = true;
      continue;
    }
    if (issue.providerPaymentId !== payment.providerPaymentId) {
      // Verification may find an adjusted attempt before replacing an earlier pending ID.
      // Only a confirmed payment is a winner whose other attempts can be ignored here.
      if (!isPaymentConfirmed(payment.status, payment.paidAt, payment.providerStatus)) disputeRecorded = true;
      continue;
    }
    disputeRecorded = true;
    if (issue.providerStatus) statuses.add(issue.providerStatus);
    // PAYMENT_DISPUTE + approved is written only when refund evidence was returned.
    if (issue.providerStatus === "approved") refundRecorded = true;
  }

  if (statuses.has("refunded")) return {
    kind: "refunded",
    label: "Reembolso informado",
    description: "O Mercado Pago informou o reembolso deste pagamento. Consulte o detalhe no Mercado Pago para acompanhar a devolução."
  };
  if (statuses.has("charged_back") || statuses.has("in_mediation")) return {
    kind: "dispute",
    label: "Contestação registrada",
    description: "Há um registro de contestação ou mediação deste pagamento no Mercado Pago. Entre em contato com a RosaGiro para acompanhar o pedido."
  };
  if (refundRecorded) return {
    kind: "refund_recorded",
    label: "Reembolso registrado",
    description: "Há um registro de reembolso neste pagamento no Mercado Pago. Consulte os detalhes e o andamento no Mercado Pago e fale com a RosaGiro sobre o pedido."
  };
  if (disputeRecorded) return {
    kind: "dispute",
    label: "Pagamento em análise",
    description: "Há uma ocorrência registrada neste pagamento. Entre em contato com a RosaGiro para acompanhar o pedido."
  };
  return null;
}
