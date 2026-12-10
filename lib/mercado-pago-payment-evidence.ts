import { isMercadoPagoProcessingStatus } from "@/lib/mercado-pago-checkout-url";
import type { MercadoPagoMode } from "@/lib/payments";

type ExpectedPayment = {
  paymentId: string;
  orderNumber: string;
  totalCents: number;
  mode: MercadoPagoMode;
};

type PaymentEvidence = "approved" | "processing" | "failed" | "review";

const rejectedStatuses = new Set(["rejected", "cancelled", "canceled"]);

export function verifyMercadoPagoPaymentEvidence(details: unknown, expected: ExpectedPayment): PaymentEvidence {
  if (!details || typeof details !== "object" || Array.isArray(details)) return "review";
  const payment = details as Record<string, unknown>;
  const id = typeof payment.id === "string" || (typeof payment.id === "number" && Number.isSafeInteger(payment.id))
    ? String(payment.id)
    : "";
  const amount = payment.transaction_amount;
  const status = typeof payment.status === "string" ? payment.status : "";
  if (
    !/^[1-9][0-9]{0,29}$/.test(id) ||
    id !== expected.paymentId ||
    payment.external_reference !== expected.orderNumber ||
    payment.currency_id !== "BRL" ||
    payment.live_mode !== (expected.mode === "mercado_pago_live") ||
    typeof amount !== "number" ||
    !Number.isFinite(amount) ||
    Math.abs(amount * 100 - expected.totalCents) > 0.000001 ||
    payment.status_detail === "partially_refunded" ||
    (payment.transaction_amount_refunded != null && payment.transaction_amount_refunded !== 0) ||
    (payment.refunds != null && (!Array.isArray(payment.refunds) || payment.refunds.length > 0))
  ) {
    return "review";
  }

  if (status === "approved") {
    // A captured payment with an approval time is sufficient to apply the existing settlement.
    const approvedAt = typeof payment.date_approved === "string" ? Date.parse(payment.date_approved) : NaN;
    return payment.captured === true && Number.isFinite(approvedAt) && approvedAt <= Date.now() + 5 * 60_000
      ? "approved"
      : "review";
  }
  if (isMercadoPagoProcessingStatus(status)) return "processing";
  if (rejectedStatuses.has(status)) return "failed";
  return "review";
}
