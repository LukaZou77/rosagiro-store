import Link from "next/link";
import { IntentLink } from "@/components/IntentLink";
import { BrandLogo } from "@/components/BrandLogo";
import { CartCount } from "@/components/CartCount";
import { CustomerSessionProvider } from "@/components/CustomerSession";
import { MobileStoreNav } from "@/components/MobileStoreNav";
import { QuickPurchaseDrawer } from "@/components/QuickPurchaseDrawer";
import { StructuredData } from "@/components/StructuredData";
import { WhatsAppLink } from "@/components/WhatsAppLink";
import { WhatsAppProvider } from "@/components/WhatsAppProvider";
import { storeJsonLd, websiteJsonLd } from "@/lib/seo";
import { legalLinks, orderTrackingPath, siteConfig, storefrontLinks } from "@/lib/site-config";
import { getStoreProfile, storeCnpjLabel, storeSocialLinks, storeTrustSignals } from "@/lib/store-profile";
import { buildGeneralWhatsAppHref } from "@/lib/whatsapp";

type CategoryLink = {
  slug: string;
  label: string;
};

export async function StoreShell({
  categories,
  children
}: {
  categories: CategoryLink[];
  children: React.ReactNode;
}) {
  const storeProfile = await getStoreProfile();
  const generalWhatsAppHref = buildGeneralWhatsAppHref("navegacao principal", storeProfile.whatsapp);
  const trustSignals = storeTrustSignals(storeProfile, 3);
  const socialLinks = storeSocialLinks(storeProfile);

  return (
    <CustomerSessionProvider>
      <WhatsAppProvider phone={storeProfile.whatsapp}>
      <StructuredData data={[storeJsonLd(storeProfile), websiteJsonLd()]} />
      <a className="skip-link" href="#conteudo-principal">
        Pular para o conteúdo principal
      </a>
      <div className="store-alert" aria-label="Condições de compra">
        <span>{siteConfig.wholesale.headerStrip}</span>
        <IntentLink href="/informacoes-da-loja">{storeCnpjLabel(storeProfile)}</IntentLink>
        <Link className="store-order-tracking" href={orderTrackingPath}>Acompanhar pedido</Link>
        <WhatsAppLink href={generalWhatsAppHref}>{siteConfig.whatsapp.serviceLabel}</WhatsAppLink>
      </div>
      <header className="topbar">
        <Link className="brand" href="/">
          <BrandLogo compact />
        </Link>
        <nav className="desktop-nav" aria-label="Categorias">
          {categories.slice(0, 5).map((category) => (
            <IntentLink key={category.slug} href={`/categoria/${category.slug}`}>
              {category.label}
            </IntentLink>
          ))}
          {storefrontLinks.slice(1, 4).map((link) => (
            <Link key={link.href} href={link.href}>
              {link.label}
            </Link>
          ))}
          <WhatsAppLink href={generalWhatsAppHref}>{siteConfig.whatsapp.label}</WhatsAppLink>
        </nav>
        <CartCount />
      </header>
      <main id="conteudo-principal" tabIndex={-1}>{children}</main>
      <footer className="site-footer">
        <div>
          <Link className="brand" href="/">
            <BrandLogo />
          </Link>
          <p>{siteConfig.description}</p>
          <p className="store-trust">{siteConfig.wholesale.storeTrust}</p>
        </div>
        <nav aria-label="Links de suporte">
          <Link href={orderTrackingPath}>Acompanhar pedido</Link>
          {legalLinks.map((link) => (
            <IntentLink key={link.href} href={link.href}>
              {link.label}
            </IntentLink>
          ))}
          <IntentLink href="/guias">Guias</IntentLink>
          <IntentLink href="/quem-somos">Quem somos</IntentLink>
          <IntentLink href="/contato">Contato</IntentLink>
          <IntentLink href="/informacoes-da-loja">Informações da loja</IntentLink>
        </nav>
        <div className="footer-trust-list" aria-label="Sinais de confiança">
          {trustSignals.map((signal) => (
            <span key={signal}>{signal}</span>
          ))}
        </div>
        {socialLinks.length ? (
          <nav aria-label="Redes sociais">
            {socialLinks.map((link) => (
              <a href={link.href} key={link.label} rel="noreferrer" target="_blank">
                {link.label}
              </a>
            ))}
          </nav>
        ) : null}
        <p className="footer-legal-identity">
          {siteConfig.businessIdentity.relationship} CNPJ {siteConfig.businessIdentity.taxId}.
        </p>
      </footer>
      <QuickPurchaseDrawer />
      <MobileStoreNav whatsappHref={generalWhatsAppHref} />
      </WhatsAppProvider>
    </CustomerSessionProvider>
  );
}
