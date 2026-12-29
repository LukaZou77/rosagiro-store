import { type AdminLocale, createAdminTranslator } from "@/lib/admin-i18n";
import { deriveBuyerPaymentAdjustment } from "@/lib/buyer-payment-adjustment";
import { isPaymentConfirmed } from "@/lib/payments";
import type { Prisma } from "@/src/generated/prisma/client";

export const orderRefundSelect = {
  select: {
    providerPaymentId: true, state: true, paidCents: true, refundedCents: true, pendingCents: true, verifiedAt: true
  }
} as const satisfies Prisma.Payment$refundArgs;

type AdjustmentOrder = Parameters<typeof deriveBuyerPaymentAdjustment>[0];
type RefundOrder = Omit<AdjustmentOrder, "payment"> & {
  totalCents: number;
  payment: (NonNullable<AdjustmentOrder["payment"]> & {
    amountCents: number;
    providerStatusDetail?: string | null;
    refund?: Prisma.PaymentRefundGetPayload<typeof orderRefundSelect> | null;
  }) | null;
};

export type RefundView = {
  label: string;
  description: string;
  amounts?: { paid: number; refunded: number; net: number; pending: number; verifiedAt: Date };
};

// Display-only projection. Never send payment identifiers, raw errors or provider payloads to buyers.
export function orderRefundView(order: RefundOrder, locale: AdminLocale = "pt-BR"): RefundView | null {
  const { payment } = order;
  if (!payment || payment.provider !== "MERCADO_PAGO") return null;
  const t = createAdminTranslator(locale);
  const legacy = deriveBuyerPaymentAdjustment(order);
  const refund = payment.refund;
  const dispute = legacy?.kind === "dispute" && legacy.label === "Contestação registrada";
  const review = {
    label: t("Pagamento em análise", "付款待核实"),
    description: t("Estamos conferindo os dados deste pagamento. Não é preciso pagar novamente.", "付款信息待核实，请勿重复收款。")
  };
  const contested = {
    label: t("Contestação registrada", "付款争议"),
    description: t("O Mercado Pago registrou uma contestação ou mediação. Fale com a RosaGiro para acompanhar o pedido.", "Mercado Pago 已记录付款争议或调解，请核对该笔付款。")
  };
  if (!refund || !payment.providerPaymentId || refund.providerPaymentId !== payment.providerPaymentId || refund.state === "NONE") {
    if (dispute) return contested;
    if (legacy?.kind === "dispute") return review;
    if (legacy || payment.providerStatusDetail === "partially_refunded") return {
      label: t("Reembolso a confirmar", "退款待核实"),
      description: t("Há um registro de reembolso no Mercado Pago. O valor ainda precisa ser confirmado.", "Mercado Pago 有退款记录，具体金额待核实。")
    };
    return null;
  }

  const { paidCents: paid, refundedCents: refunded, pendingCents: pending, verifiedAt, state } = refund;
  const underReview = {
    label: t("Reembolso em análise", "退款待核实"),
    description: t("Estamos conferindo o reembolso com o Mercado Pago. Não é preciso pagar novamente.", "退款待核实，请勿重复收款。")
  };
  const unresolved = dispute || state === "DISPUTE" ? contested : underReview;
  if (!verifiedAt || !isPaymentConfirmed(payment.status, payment.paidAt, payment.providerStatus) ||
      paid !== payment.amountCents || paid !== order.totalCents || !Number.isSafeInteger(paid) || paid <= 0 ||
      !Number.isSafeInteger(refunded) || refunded < 0 || refunded > paid) return unresolved;

  const net = paid - refunded;
  const validPending = Number.isSafeInteger(pending) && pending >= 0 && pending <= net;
  const amounts = { paid, refunded, net, pending: validPending ? pending : 0, verifiedAt };
  const full = state === "FULL" && net === 0;
  const partial = state === "PARTIAL" && refunded > 0 && net > 0;
  const processing = state === "PROCESSING" && pending > 0;
  if (!validPending || (!full && (dispute || legacy?.kind === "refunded" || (!partial && !processing)))) {
    const lastVerified = t("Os valores mostram a última confirmação do Mercado Pago.", "金额为上次核实结果。");
    return {
      ...unresolved,
      description: unresolved.description + " " + lastVerified,
      amounts: { ...amounts, pending: 0 }
    };
  }
  if (pending > 0) return {
    label: refunded > 0 ? t("Reembolso parcial · outro em andamento", "部分已退，另有退款处理中") : t("Reembolso em andamento", "退款处理中"),
    description: t("O valor em andamento ainda não foi descontado do total pago. Acompanhe a devolução no Mercado Pago.", "处理中金额暂未从实付中扣除，以 Mercado Pago 确认结果为准。"),
    amounts
  };
  return {
    label: net === 0 ? t("Reembolso integral", "已全额退款") : t("Reembolso parcial", "已部分退款"),
    description: dispute
      ? t("O Mercado Pago confirmou o reembolso integral. Há também um registro de contestação neste pagamento.", "Mercado Pago 已确认全额退款，该笔付款另有争议记录。")
      : t("O Mercado Pago confirmou o reembolso. Acompanhe o crédito nos detalhes do pagamento.", "Mercado Pago 已确认退款，实际到账情况请在支付渠道查询。"),
    amounts
  };
}
