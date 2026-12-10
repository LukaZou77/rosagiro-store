import type { Metadata } from "next";
import { OrderRecoveryClient } from "@/components/OrderRecoveryClient";
import { StoreShell } from "@/components/StoreShell";
import { getCategories } from "@/lib/catalog";
import { orderRecoverySecret } from "@/lib/order-recovery";
import { noIndexMetadata } from "@/lib/seo";
import { buildWhatsAppBaseHref } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";
export const metadata: Metadata = noIndexMetadata("Acompanhar pedido", "Encontre seu pedido na RosaGiro.");

export default async function OrderRecoveryPage() {
  const categories = await getCategories();
  return (
    <StoreShell categories={categories}>
      <section className="confirmation order-confirmation" aria-labelledby="order-recovery-title">
        <p className="eyebrow">Pedido RosaGiro</p>
        <h1 id="order-recovery-title">Acompanhar pedido</h1>
        <p>Use o WhatsApp informado na compra para encontrar seus pedidos, mesmo sem o número do pedido.</p>
        <OrderRecoveryClient available={Boolean(orderRecoverySecret())} />
        <p>
          <a href={buildWhatsAppBaseHref()}>Preciso de ajuda com meu pedido</a>
        </p>
      </section>
    </StoreShell>
  );
}
