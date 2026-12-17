import { productDisplayName } from "@/lib/display-text";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AssistedTransfer } from "@/components/AssistedTransfer";
import { CopyOrderNumber } from "@/components/CopyOrderNumber";
import { MercadoPagoPaymentRecovery } from "@/components/MercadoPagoPaymentRecovery";
import { OrderFulfillmentProgress } from "@/components/OrderFulfillmentProgress";
import { PixPaymentInfo } from "@/components/PixPaymentInfo";
import { OrderConversionTracker } from "@/components/OrderConversionTracker";
import { StoreShell } from "@/components/StoreShell";
import { WhatsAppLink } from "@/components/WhatsAppLink";
import { buyerPaymentAdjustmentSelect, deriveBuyerPaymentAdjustment } from "@/lib/buyer-payment-adjustment";
import { getCategories } from "@/lib/catalog";
import { formatCep } from "@/lib/cep";
import { prisma } from "@/lib/db";
import { isSeparateFreight } from "@/lib/freight-policy";
import { mercadoPagoPaymentHold } from "@/lib/mercado-pago-checkout-url";
import { money } from "@/lib/money";
import { hasOrderAccess } from "@/lib/order-access";
import { recoveryOrderNumber } from "@/lib/order-recovery-core";
import {
  isPaymentConfirmed,
  isPendingAssistedTransfer,
  mercadoPagoReturnMessage,
  paymentMethodLabel,
  paymentProviderLabel,
  paymentStatusLabel,
  simulatedPaymentConfirmedStatus,
  simulatedPaymentPendingStatus
} from "@/lib/payments";
import { noIndexMetadata } from "@/lib/seo";
import { orderTrackingPath } from "@/lib/site-config";
import { getPublicPixPaymentAccount, getStoreProfile, pixPaymentAccountFromPayload } from "@/lib/store-profile";
import { buildOrderPaymentWhatsAppHref, buildWhatsAppBaseHref } from "@/lib/whatsapp";

type PageProps = {
  params: Promise<{ orderNumber: string }>;
  searchParams?: Promise<{ mp?: string }>;
};

export const metadata: Metadata = noIndexMetadata("Pedido", "Acompanhamento de pedido RosaGiro.");
export const dynamic = "force-dynamic";

export default async function OrderPage({ params, searchParams }: PageProps) {
  const { orderNumber } = await params;
  const authorized = await hasOrderAccess(orderNumber);
  if (!authorized) {
    const categories = await getCategories();
    const knownOrder = recoveryOrderNumber(orderNumber);
    const recoveryHref = knownOrder ? `${orderTrackingPath}?pedido=${encodeURIComponent(knownOrder)}` : orderTrackingPath;
    const supportHref = `${buildWhatsAppBaseHref()}?text=${encodeURIComponent("Oi, preciso de um novo link seguro para acompanhar meu pedido.")}`;
    return (
      <StoreShell categories={categories}>
        <section className="confirmation order-confirmation">
          <p className="eyebrow">Acesso ao pedido</p>
          <h1>Recupere o acesso ao seu pedido.</h1>
          <p>Use o WhatsApp informado na compra para encontrar seu pedido, mesmo sem o número.</p>
          <div className="empty-actions">
            <Link className="button primary" href={recoveryHref} prefetch={false}>Acompanhar pedido</Link>
            <WhatsAppLink className="button whatsapp" href={supportHref}>Falar com atendimento</WhatsAppLink>
            <Link className="button secondary" href="/">Voltar ao início</Link>
          </div>
        </section>
      </StoreShell>
    );
  }
  const query = searchParams ? await searchParams : {};
  const [categories, order, storeProfile] = await Promise.all([
    getCategories(),
    prisma.order.findUnique({
      where: { orderNumber },
      include: { items: true, payment: true, paymentReviewIssues: buyerPaymentAdjustmentSelect.paymentReviewIssues }
    }),
    getStoreProfile()
  ]);

  if (!order) notFound();
  const adjustment = deriveBuyerPaymentAdjustment(order);
  const assistedTransfer = !adjustment && isPendingAssistedTransfer(order);
  const paymentConfirmed = isPaymentConfirmed(order.payment?.status, order.payment?.paidAt, order.payment?.providerStatus);
  const simulated = order.payment?.providerStatus === simulatedPaymentConfirmedStatus;
  const canceled = order.status === "CANCELED";
  const shipped = order.status === "SHIPPED";
  const closed = canceled || shipped;
  const isMercadoPago = order.payment?.provider === "MERCADO_PAGO";
  const showTracker = !adjustment && !simulated && order.payment?.providerStatus !== simulatedPaymentPendingStatus;
  const awaitingMercadoPago = isMercadoPago && !adjustment && !paymentConfirmed && !closed;
  const returnedFromMercadoPago = awaitingMercadoPago && Boolean(mercadoPagoReturnMessage(query.mp));
  const displayPaymentStatus = canceled ? "Pedido cancelado" : simulated ? "Simulação concluída" :
    isMercadoPago && paymentConfirmed ? "Pagamento confirmado" :
    paymentStatusLabel(paymentConfirmed ? "PAID" : order.payment?.status === "FAILED" ? "FAILED" : "PENDING");
  const showPaymentStatus = Boolean(adjustment) || (!awaitingMercadoPago && (!shipped || paymentConfirmed || simulated));
  const separateFreight = isSeparateFreight(order);
  const streetLine = [order.street, order.number, order.complement].filter(Boolean).join(", ");
  const localityLine = [order.district, [order.city, order.state].filter(Boolean).join("/"),
    order.cep && `CEP ${formatCep(order.cep)}`].filter(Boolean).join(" · ");
  const pixAccount =
    order.payment?.method === "PIX"
      ? pixPaymentAccountFromPayload(order.payment.providerPayload) || getPublicPixPaymentAccount(storeProfile)
      : null;
  const paymentWhatsAppHref = buildOrderPaymentWhatsAppHref(order.orderNumber, order.totalCents, storeProfile.whatsapp);

  return (
    <StoreShell categories={categories}>
        {showTracker ? <OrderConversionTracker
          orderNumber={order.orderNumber}
          orderStatus={order.status}
          paymentConfirmed={paymentConfirmed}
          totalCents={order.totalCents}
          items={order.items.map((item) => ({
            productSlug: item.productSlug,
            productName: item.productName,
            productBrand: item.productBrand,
            productSkuName: item.productSkuName,
            unitPriceCents: item.unitPriceCents,
            quantity: item.quantity
          }))}
        /> : null}
      <section className="confirmation order-confirmation">
        <p className="eyebrow">Pedido RosaGiro</p>
        <h1>{shipped ? "Pedido enviado." : canceled ? "Pedido cancelado." :
          paymentConfirmed && order.status === "FULFILLING" ? "Pedido em separação." :
          adjustment ? `${adjustment.label}.` :
          paymentConfirmed ? "Pagamento confirmado." : simulated ? "Pagamento de teste concluído." : "Pedido criado."}</h1>
        <p>{order.customerName}, confira aqui os detalhes do seu pedido.</p>
        {returnedFromMercadoPago ? (
          <p className="payment-return-note">Você voltou do Mercado Pago. Verifique a situação do pagamento abaixo.</p>
        ) : null}
        <div className="confirmation-card">
          <CopyOrderNumber orderNumber={order.orderNumber} />
          <strong>{separateFreight ? "Pagamento dos produtos" : "Pagamento do pedido"}</strong>
          <small>
            {assistedTransfer ? "Transferência bancária" : simulated ? "Pagamento de teste" :
              `${paymentProviderLabel(order.payment?.provider)} - ${paymentMethodLabel(order.payment?.method)}`}
            <span role="status">{showPaymentStatus ? ` / ${adjustment?.label ?? displayPaymentStatus}` : null}</span>
            {` / ${separateFreight ? "Valor dos produtos" : "Total"}: ${money(order.totalCents)}`}
          </small>
          {adjustment ? <p>{adjustment.description}</p> : null}
        </div>
        {assistedTransfer ? <AssistedTransfer orderNumber={order.orderNumber} whatsappPhone={storeProfile.whatsapp} /> : null}
        {awaitingMercadoPago ? (
          <div className="order-payment-recovery">
            <MercadoPagoPaymentRecovery
              key={order.orderNumber}
              orderNumber={order.orderNumber}
              supportHref={buildOrderPaymentWhatsAppHref(order.orderNumber, order.totalCents, storeProfile.whatsapp, "payment_review")}
              initialStatus={mercadoPagoPaymentHold(order.payment) ?? "unknown"}
              refreshOrderOnFinalState
            />
          </div>
        ) : null}
        {order.trackingCode ? (
          <div className="address-match-card">
            <span>Rastreamento da entrega</span>
            <strong>{order.fulfillmentCarrier}</strong>
            <small>Código de rastreio: {order.trackingCode}</small>
          </div>
        ) : null}
        <OrderFulfillmentProgress order={order} closed={closed} whatsappPhone={storeProfile.whatsapp} showContact={!assistedTransfer} />
        {pixAccount && !closed && !paymentConfirmed && !isMercadoPago ? (
          <>
            <PixPaymentInfo account={pixAccount} orderNumber={order.orderNumber} totalCents={order.totalCents} />
            <WhatsAppLink className="button whatsapp" href={paymentWhatsAppHref}>
              Enviar comprovante pelo WhatsApp
            </WhatsAppLink>
          </>
        ) : null}
        <div className={`address-match-card ${order.addressMatchStatus.toLowerCase().replace("_", "-")}`}>
          <span>{order.shippingMethod === "RETIRADA_LOCAL" ? "Endereço informado no pedido" : "Endereço de entrega"}</span>
          {streetLine && <strong>{streetLine}</strong>}
          {localityLine && <strong>{localityLine}</strong>}
          {!streetLine && !localityLine && order.addressMatchFormatted && <strong>{order.addressMatchFormatted}</strong>}
          {order.addressMatchStatus === "VALIDATED" && <small>Endereço validado.</small>}
          {order.addressMatchStatus === "NEEDS_REVIEW" && !closed && <small>Confira os dados do endereço antes do envio.</small>}
        </div>
        {!separateFreight ? (
          <div className={`address-match-card ${order.shippingQuoteStatus.toLowerCase().replace("_", "-")}`}>
            <span>{order.shippingServiceLabel || "Entrega"}</span>
            <strong>
              {money(order.shippingCents)}
              {order.shippingWeightGrams ? ` / ${(order.shippingWeightGrams / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 3 })} kg` : !closed ? " / peso a conferir" : null}
            </strong>
            <small>{order.shippingQuoteMessage || (closed ? "Valor do frete registrado no pedido." : "Frete salvo para conferência operacional.")}</small>
          </div>
        ) : null}
        <div className="order-items">
          {order.items.map((item) => (
            <div key={item.id}>
              <span>
                {productDisplayName(item.productName, item.productBrand)}
                {item.productSkuName ? ` - ${item.productSkuName}` : ""}
                <br />
                <small>
                  {item.packagePieces && item.packageCount && item.packagePriceCents ? (
                    <>
                      {item.packageCount} {item.packageCount === 1 ? "embalagem" : "embalagens"} de {item.packagePieces} {item.packagePieces === 1 ? "unidade" : "unidades"}
                      {" · "}{money(item.packagePriceCents)} por embalagem
                    </>
                  ) : (
                    <>{item.quantity} {item.quantity === 1 ? "unidade" : "unidades"}</>
                  )}
                </small>
              </span>
              <strong>{money(item.lineTotalCents)}</strong>
            </div>
          ))}
        </div>
        <Link className="button primary" href="/">
          Voltar ao início
        </Link>
      </section>
    </StoreShell>
  );
}
