import type { AdminLocale } from "@/lib/admin-i18n";
import { hasSettledJtFreight } from "@/lib/jt-dispatch";
import { verifyMercadoPagoPaymentEvidence } from "@/lib/mercado-pago-payment-evidence";
import { isMercadoPagoMode, paymentModeForEnvironment, type PaymentMode } from "@/lib/payments";

type Settlement = Parameters<typeof hasSettledJtFreight>[0];
type MethodOrder = Settlement & {
  orderNumber: string;
  payment: (NonNullable<Settlement["payment"]> & {
    providerExternalReference: string | null;
    providerPayload: unknown;
  }) | null;
};

// Display only. The checkout selection remains unchanged even if the buyer switched at Mercado Pago.
function receiptMethod(order: MethodOrder, mode: PaymentMode) {
  const payment = order.payment;
  if (!isMercadoPagoMode(mode) || !hasSettledJtFreight(order) || !payment?.providerPaymentId ||
      payment.syncError || payment.providerExternalReference !== order.orderNumber ||
      payment.providerStatusDetail !== "accredited") return null;
  const receipt = payment.providerPayload;
  if (!receipt || typeof receipt !== "object" || Array.isArray(receipt) ||
      verifyMercadoPagoPaymentEvidence(receipt, {
        paymentId: payment.providerPaymentId, orderNumber: order.orderNumber, totalCents: order.totalCents, mode
      }) !== "approved") return null;
  const details = receipt as Record<string, unknown>;
  if (details.status_detail !== "accredited" || typeof details.date_approved !== "string" ||
      Date.parse(details.date_approved) !== payment.paidAt?.getTime()) return null;
  const method = details.payment_method_id;
  if (method === "pix" && details.payment_type_id === "bank_transfer") return "PIX";
  if (details.payment_type_id === "credit_card" && typeof method === "string" &&
      method !== "pix" && /^[a-z0-9_-]+$/.test(method)) return "CREDIT_CARD";
  return null;
}

export function jtPaymentMethodLabels(
  order: MethodOrder, locale: AdminLocale = "pt-BR", mode: PaymentMode = paymentModeForEnvironment()
) {
  if (order.shippingQuoteStatus !== "JT_QUOTED" || order.payment?.provider !== "MERCADO_PAGO") return null;
  const zh = locale === "zh-CN";
  const actual = receiptMethod(order, mode);
  const initial = order.payment.method;
  const label = (value: string) => value === "PIX" ? "Pix" : zh ? "信用卡" : "Cartão de crédito";
  return {
    actual: actual ? (zh ? `实付方式：${label(actual)}` : `Forma utilizada: ${label(actual)}`)
      : zh ? "实付方式待确认" : "Forma de pagamento a confirmar",
    initial: initial === "PIX" || initial === "CREDIT_CARD"
      ? (zh ? `初选方式：${label(initial)}` : `Escolha inicial: ${label(initial)}`) : null
  };
}
