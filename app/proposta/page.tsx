import Link from "next/link";
import type { Metadata } from "next";
import "@/components/StoreVisuals.css";
import { BrandLogo } from "@/components/BrandLogo";
import { WhatsAppProvider } from "@/components/WhatsAppProvider";
import { CustomerSessionProvider } from "@/components/CustomerSession";
import { ProposalReview } from "@/components/ProposalReview";
import { isJtCheckoutEnabled, isJtDemoDatabase, releaseUnavailable } from "@/lib/jt-freight";
import { noIndexMetadata } from "@/lib/seo";
import { getStoreProfile, storeTrustSignals } from "@/lib/store-profile";
import { mercadoPagoReady } from "@/lib/mercado-pago";
import { buildWhatsAppBaseHref } from "@/lib/whatsapp";
import { MessageCircle } from "lucide-react";
import styles from "@/components/ProposalReview.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  ...noIndexMetadata("Confira seu pedido", "Revise os itens e valores da sua seleção na RosaGiro."),
  referrer: "same-origin"
};

export default async function ProposalPage() {
  const profile = await getStoreProfile();
  const support = buildWhatsAppBaseHref(profile.whatsapp);
  const jtEnabled = isJtCheckoutEnabled();
  return (
    <CustomerSessionProvider>
      <WhatsAppProvider phone={profile.whatsapp}>
        <header className={styles.header}>
          <div>
            <Link prefetch={false} className="brand" href="/" aria-label="RosaGiro"><BrandLogo /></Link>
            <a href={support} target="_blank" rel="noopener noreferrer"><MessageCircle size={18} />Atendimento</a>
          </div>
        </header>
        <main id="conteudo-principal">
          <ProposalReview
            support={support}
            trustSignals={storeTrustSignals(profile)}
            jtEnabled={jtEnabled}
            unavailable={releaseUnavailable() || (jtEnabled && isJtDemoDatabase())}
            allowCreditCard={mercadoPagoReady()}
          />
        </main>
      </WhatsAppProvider>
    </CustomerSessionProvider>
  );
}
