import type { Metadata } from "next";
import { releaseUnavailable, isJtCheckoutEnabled } from "@/lib/jt-freight";
import { CartClient } from "@/components/CartClient";
import { StoreShell } from "@/components/StoreShell";
import { getCategories } from "@/lib/catalog";
import { noIndexMetadata } from "@/lib/seo";
import { getStoreProfile, storeTrustSignals } from "@/lib/store-profile";

export const metadata: Metadata = noIndexMetadata("Pedido de atacado", "Monte seu pedido de atacado RosaGiro por embalagem fechada.");

export default async function CartPage() {
  const [categories, storeProfile] = await Promise.all([getCategories(), getStoreProfile()]);
  if (releaseUnavailable()) {
    return <StoreShell categories={categories}>
      <section className="container" role="alert">
        <h1>Não foi possível confirmar a entrega</h1>
        <p>Tente novamente em alguns minutos ou fale com o atendimento pelo WhatsApp.</p>
      </section>
    </StoreShell>;
  }
  return (
    <StoreShell categories={categories}>
      <CartClient jtEnabled={isJtCheckoutEnabled()} trustSignals={storeTrustSignals(storeProfile)} />
    </StoreShell>
  );
}
