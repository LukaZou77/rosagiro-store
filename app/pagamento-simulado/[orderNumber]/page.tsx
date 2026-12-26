import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AssistedTransfer } from "@/components/AssistedTransfer";
import { CopyOrderNumber } from "@/components/CopyOrderNumber";
import { PixPaymentInfo } from "@/components/PixPaymentInfo";
import { SimulatePaymentButton } from "@/components/SimulatePaymentButton";
import { StoreShell } from "@/components/StoreShell";
import { WhatsAppLink } from "@/components/WhatsAppLink";
import { getCategories } from "@/lib/catalog";
import { prisma } from "@/lib/db";
import { isJtLocalSimulation } from "@/lib/jt-freight";
import { money } from "@/lib/money";
import { hasOrderAccess } from "@/lib/order-access";
import { orderPickupDisplay } from "@/lib/order-pickup-display";
import { PickupCard } from "@/app/pedido/PickupCard";
import {
  canConfirmSimulatedPayment,
  isPaymentConfirmed,
  isPendingAssistedTransfer,
  paymentMethodLabel,
  simulatedPaymentConfirmedStatus,
  simulatedPaymentEnabled
} from "@/lib/payments";
import { noIndexMetadata } from "@/lib/seo";
import { orderTrackingPath } from "@/lib/site-config";
import { getPublicPixPaymentAccount, getStoreProfile, pixPaymentAccountFromPayload } from "@/lib/store-profile";
import { buildOrderPaymentWhatsAppHref, buildWhatsAppBaseHref } from "@/lib/whatsapp";

type PageProps = {
  params: Promise<{ orderNumber: string }>;
};

export const metadata: Metadata = noIndexMetadata("Pagamento", "Confirmação de pagamento RosaGiro.");
export const dynamic = "force-dynamic";

export default async function SimulatedPaymentPage({ params }: PageProps) {
  const { orderNumber } = await params;
  const authorized = await hasOrderAccess(orderNumber);
  if (!authorized) {
    const categories = await getCategories();
    const supportHref = `${buildWhatsAppBaseHref()}?text=${encodeURIComponent("Oi, preciso de um novo link seguro para acessar meu pedido.")}`;
    return (
      <StoreShell categories={categories}>
        <section className="confirmation">
          <p className="eyebrow">Acesso ao pagamento</p>
          <h1>Recupere o acesso ao seu pedido.</h1>
          <p>Use o WhatsApp informado na compra para encontrar seu pedido, mesmo sem o número.</p>
          <div className="empty-actions">
            <Link className="button primary" href={orderTrackingPath}>Acompanhar pedido</Link>
            <WhatsAppLink className="button whatsapp" href={supportHref}>Falar com atendimento</WhatsAppLink>
            <Link className="button secondary" href="/">Voltar ao início</Link>
          </div>
        </section>
      </StoreShell>
    );
  }
  const [categories, order, storeProfile] = await Promise.all([
    getCategories(),
    prisma.order.findUnique({
      where: { orderNumber },
      include: { items: true, payment: true }
    }),
    getStoreProfile()
  ]);

  if (!order) notFound();
  if (order.payment?.provider === "MERCADO_PAGO") redirect(`/pedido/${encodeURIComponent(orderNumber)}`);
  const paymentConfirmed = isPaymentConfirmed(order.payment?.status, order.payment?.paidAt, order.payment?.providerStatus);
  const testConfirmed = order.payment?.providerStatus === simulatedPaymentConfirmedStatus;
  const canceled = order.status === "CANCELED";
  const assistedTransfer = isPendingAssistedTransfer(order);
  const showSimulation = !canceled && !testConfirmed && simulatedPaymentEnabled() && canConfirmSimulatedPayment(order.payment);
  const jtLocal = order.shippingQuoteStatus === "JT_QUOTED" && isJtLocalSimulation();
  const pickup = orderPickupDisplay(order.shippingQuoteStatus);
  const pixAccount =
    order.payment?.method === "PIX"
      ? pixPaymentAccountFromPayload(order.payment.providerPayload) || getPublicPixPaymentAccount(storeProfile)
      : null;
  const pix = order.payment?.method === "PIX";
  const paymentWhatsAppHref = buildOrderPaymentWhatsAppHref(
    order.orderNumber,
    order.totalCents,
    storeProfile.whatsapp,
    pixAccount ? "proof" : "pix_details"
  );

  return (
    <StoreShell categories={categories}>
      <section className="confirmation">
        <p className="eyebrow">Confirmação do pedido</p>
        <h1>{canceled ? "Pedido cancelado." : paymentConfirmed ? "Pagamento confirmado." : testConfirmed ? "Pagamento de teste concluído." : "Pedido recebido."}</h1>
        {showSimulation ? <p>{jtLocal ? "Pagamento de teste, sem cobrança real." : "Use este botão para simular o pagamento no ambiente de teste."}</p> : null}
        {!canceled && !paymentConfirmed && !testConfirmed && !showSimulation && pix ? (
          <p>Aguarde a confirmação do estoque e dos dados de pagamento pelo atendimento no WhatsApp.</p>
        ) : null}
        <div className="confirmation-card">
          <CopyOrderNumber orderNumber={order.orderNumber} />
          <small>
            {assistedTransfer ? "Transferência bancária" : showSimulation || testConfirmed ? "Pagamento de teste" : paymentMethodLabel(order.payment?.method)} / {pickup ? "Valor dos produtos" : "Total"}: {money(order.totalCents)}
          </small>
        </div>
        {pickup && <PickupCard pickup={pickup} orderNumber={order.orderNumber} whatsappPhone={storeProfile.whatsapp} closed={canceled || order.status === "SHIPPED"} />}
        {order.shippingQuoteStatus === "JT_QUOTED" && (
          <div className="summary-block">
            <div><span>Produtos</span><strong>{money(order.subtotalCents)}</strong></div>
            {order.discountCents > 0 && <div><span>Desconto</span><strong>−{money(order.discountCents)}</strong></div>}
            <div><span>Frete · J&amp;T Express</span><strong>{money(order.shippingCents)}</strong></div>
            <div className="summary-total"><span>Total com frete</span><strong>{money(order.totalCents)}</strong></div>
          </div>
        )}
        {canceled || paymentConfirmed || testConfirmed ? (
          <Link className="button primary" href={`/pedido/${order.orderNumber}`}>
            Acompanhar pedido
          </Link>
        ) : showSimulation ? (
          <SimulatePaymentButton orderNumber={order.orderNumber} jtLocal={jtLocal} />
        ) : pixAccount ? (
          <>
            <PixPaymentInfo account={pixAccount} orderNumber={order.orderNumber} totalCents={order.totalCents} />
            <WhatsAppLink className="button whatsapp" href={paymentWhatsAppHref}>
              Enviar comprovante pelo WhatsApp
            </WhatsAppLink>
            <Link className="button secondary" href={`/pedido/${order.orderNumber}`}>
              Acompanhar pedido
            </Link>
          </>
        ) : pix ? (
          <div className="address-match-card needs-review">
            <span>Pix com atendimento</span>
            <strong>Os dados Pix serão confirmados pelo WhatsApp.</strong>
            <small>Envie o número do pedido para receber a chave atual e evitar pagar em conta incorreta.</small>
            <WhatsAppLink className="button whatsapp" href={paymentWhatsAppHref}>
              Falar no WhatsApp
            </WhatsAppLink>
          </div>
        ) : (
          <>
            {assistedTransfer ? <AssistedTransfer orderNumber={order.orderNumber} whatsappPhone={storeProfile.whatsapp} /> : null}
            <Link className="button secondary" href={`/pedido/${order.orderNumber}`}>
              Acompanhar pedido
            </Link>
          </>
        )}
      </section>
    </StoreShell>
  );
}
