import { WhatsAppLink } from "@/components/WhatsAppLink";
import { isSeparateFreight } from "@/lib/freight-policy";
import { money } from "@/lib/money";
import { buildWhatsAppBaseHref } from "@/lib/whatsapp";
import type { Order, OrderStockCheckStatus, SeparateFreightProgress } from "@/src/generated/prisma/client";

const stockLabels = {
  PENDING: "Aguardando registro da conferência",
  CONFIRMED: "Disponibilidade confirmada pela RosaGiro",
  ACTION_REQUIRED: "Precisamos ajustar os itens do pedido"
} satisfies Record<OrderStockCheckStatus, string>;

const freightDetails: Record<SeparateFreightProgress, { label: string; note?: string }> = {
  AWAITING_QUOTE: {
    label: "Aguardando registro da cotação",
    note: "O atendimento calcula o frete pelo peso e pelas dimensões do pacote."
  },
  QUOTED: {
    label: "Cotação registrada, aguardando sua aprovação",
    note: "Confira o valor com o atendimento. Se preferir recusar a cotação, fale conosco por aqui para revisar o pedido."
  },
  APPROVED: {
    label: "Cotação aprovada",
    note: "Combine o pagamento do frete separadamente com o atendimento."
  },
  PAID: { label: "Pagamento do frete confirmado pela RosaGiro" },
  NOT_REQUIRED: { label: "Sem cobrança de frete" }
};

type ProgressOrder = Pick<Order, "orderNumber" | "shippingQuoteStatus" | "stockCheckStatus" | "separateFreightProgress" | "separateFreightQuotedCents">;

export function OrderFulfillmentProgress({ order, closed, whatsappPhone, showContact = true }: {
  order: ProgressOrder;
  closed: boolean;
  whatsappPhone?: string | null;
  showContact?: boolean;
}) {
  const separateFreight = isSeparateFreight(order);
  const stockNeedsAction = !closed && order.stockCheckStatus === "ACTION_REQUIRED";
  const showStock = !closed || order.stockCheckStatus === "CONFIRMED";
  const freight = order.separateFreightProgress;
  const freightFinished = freight === "PAID" || freight === "NOT_REQUIRED";
  const quoteAmount = order.separateFreightQuotedCents;
  const showFreight = separateFreight && (!closed || freightFinished || quoteAmount !== null);
  const freightNeedsAction = showFreight && !closed && !freightFinished;
  const supportSubject = stockNeedsAction ? (freightNeedsAction ? "os itens e o frete" : "os itens") : "o frete";
  const supportHref = `${buildWhatsAppBaseHref(whatsappPhone)}?text=${encodeURIComponent(`Oi, gostaria de falar sobre ${supportSubject} do pedido ${order.orderNumber}.`)}`;

  return (
    <>
      {showStock ? (
        <div className={order.stockCheckStatus === "CONFIRMED" ? "address-match-card" : "address-match-card needs-review"}>
          <span>Estoque</span>
          <strong>{stockLabels[order.stockCheckStatus]}</strong>
          {showContact && stockNeedsAction ? (
            <WhatsAppLink className="button whatsapp" href={supportHref}>Falar sobre {supportSubject} no WhatsApp</WhatsAppLink>
          ) : null}
        </div>
      ) : null}
      {showFreight ? (
        <div className={freightNeedsAction ? "address-match-card needs-review" : "address-match-card"}>
          <span>Frete à parte</span>
          <strong>{closed && !freightFinished ? "Cotação registrada para este pedido" : freightDetails[freight].label}</strong>
          {quoteAmount !== null ? <strong>{money(quoteAmount)}</strong> : null}
          {!closed && freightDetails[freight].note ? <small>{freightDetails[freight].note}</small> : null}
          {showContact && freightNeedsAction && !stockNeedsAction ? (
            <WhatsAppLink className="button whatsapp" href={supportHref}>Falar sobre o frete no WhatsApp</WhatsAppLink>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
