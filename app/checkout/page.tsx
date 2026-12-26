import type { Metadata } from "next";
import { releaseUnavailable, isJtCheckoutEnabled, isJtDemoDatabase } from "@/lib/jt-freight";
import { CheckoutClient } from "@/components/CheckoutClient";
import { StoreShell } from "@/components/StoreShell";
import { getCategories } from "@/lib/catalog";
import { noIndexMetadata } from "@/lib/seo";
import { getStoreProfile, storeTrustSignals } from "@/lib/store-profile";
import { simulatedPaymentEnabled } from "@/lib/payments";
import { mercadoPagoReady } from "@/lib/mercado-pago";

export const metadata: Metadata = noIndexMetadata("Checkout", "Checkout de compra RosaGiro.");

export default async function CheckoutPage() {
  const [categories, storeProfile] = await Promise.all([getCategories(), getStoreProfile()]);
  const jtEnabled = isJtCheckoutEnabled();
  const testPayments = simulatedPaymentEnabled();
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
      <CheckoutClient
        jtEnabled={jtEnabled}
        previewOnly={jtEnabled && isJtDemoDatabase() && !testPayments}
        trustSignals={storeTrustSignals(storeProfile)}
        testPayments={testPayments}
        allowCreditCard={mercadoPagoReady()}
      />
    </StoreShell>
  );
}
