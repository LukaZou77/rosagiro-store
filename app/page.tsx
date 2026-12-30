import { combinedFreightCopy } from "@/lib/freight-copy";
import { ArrowRight, ArrowDownNarrowWide, ClipboardList, Package, ShoppingBag, Tags, Truck } from "lucide-react";
import { HomeShowcase } from "@/components/HomeShowcase";
import { HomeRecentProvider, HomeRecentShelf } from "@/components/HomeRecent";
import { StoreSearch } from "@/components/StoreSearch";
import { ContinuousSwitch } from "@/components/StoreEnhancements";
import { ShoppingEntry } from "@/components/ShoppingLibrary";
import { shouldDisplayProductBrand } from "@/lib/display-text";
import { loadHomeRecent } from "./recent-products";
import type { Metadata } from "next";
import { IntentLink } from "@/components/IntentLink";
import { OptimizedProductImage } from "@/components/OptimizedProductImage";
import { ProductCard } from "@/components/ProductCard";
import { StoreShell } from "@/components/StoreShell";
import { StoreTrustSignals } from "@/components/StoreTrustSignals";
import { WhatsAppLink } from "@/components/WhatsAppLink";
import { getCategories, getFeaturedBrands, getHomeProducts, getProductCount } from "@/lib/catalog";
import { getPublishedGuideArticles } from "@/lib/guide-articles";
import { money } from "@/lib/money";
import { storefrontPaymentLabel } from "@/lib/payments";
import { siteConfig, siteUrl } from "@/lib/site-config";
import { getStoreProfile } from "@/lib/store-profile";
import { buildGeneralWhatsAppHref } from "@/lib/whatsapp";

export const metadata: Metadata = {
  title: {
    absolute: `${siteConfig.name} | ${siteConfig.tagline}`
  },
  alternates: {
    canonical: siteUrl()
  }
};

function displayPriceLabel(product: Awaited<ReturnType<typeof getHomeProducts>>[number]) {
  return money(product.priceCents);
}

export default async function HomePage() {
  const [categories, brands, products, storeProfile, productCount, guideArticles] = await Promise.all([
    getCategories(),
    getFeaturedBrands(),
    getHomeProducts(),
    getStoreProfile(),
    getProductCount(),
    getPublishedGuideArticles({ take: 3 })
  ]);
  const featuredProducts = products.slice(0, 3);
  const quickCategories = categories.slice(0, 4);
  const whatsappHref = buildGeneralWhatsAppHref("home atacado", storeProfile.whatsapp);
  const homeTrustSignals = [
    "Atendimento pelo WhatsApp",
    "Entrega para todo o Brasil",
    storefrontPaymentLabel
  ];
  const stats = [
    { value: `${productCount}+`, label: siteConfig.homePromotions.stats.productsLabel },
    { value: `${categories.length}`, label: siteConfig.homePromotions.stats.categoriesLabel },
    { value: `${brands.length}+`, label: siteConfig.homePromotions.stats.brandsLabel }
  ];
  const wholesaleBandTrustPoints = siteConfig.homePromotions.trustPoints;
  const wholesaleBandDeliveryModes = siteConfig.wholesale.deliveryModes;

  return (
    <StoreShell categories={categories}>
      <HomeRecentProvider loadRecent={loadHomeRecent}>
      <section className="hero promo-hero">
        <div className="hero-copy">
          <p className="eyebrow">{siteConfig.hero.eyebrow}</p>
          <h1>{siteConfig.hero.title}</h1>
          <p>{siteConfig.hero.body}</p>
        </div>
        <div className="hero-shop-actions">
          <StoreSearch />
          <div className="rg-home-actions">
            <IntentLink href="/promocoes"><Tags size={16} aria-hidden /> Ver ofertas</IntentLink>
            <ShoppingEntry inline />
          </div>
          <div className="home-quick-links" aria-label="Atalhos para comprar por categoria">
            <span>Comprar por:</span>
            {quickCategories.map((category) => (
              <IntentLink href={`/categoria/${category.slug}`} key={category.slug}>
                {category.label}
              </IntentLink>
            ))}
            <IntentLink href="/marcas">Marcas</IntentLink>
          </div>
        </div>
        <div className="hero-campaign-visual">
          <OptimizedProductImage
            src="/assets/rosagiro-atacado-hero.webp"
            alt="Estoque organizado de cosméticos no atacado para lojistas e revendedores"
            fill
            sizes="100vw"
            priority
          />
        </div>
        {featuredProducts.length ? (
          <HomeShowcase key={featuredProducts.map((product) => product.slug).join("|")}>
            {featuredProducts.map((product, index) => (
              <IntentLink className="hero-product" href={`/produto/${product.slug}`} key={product.slug}>
                <OptimizedProductImage
                  src={product.image}
                  alt={product.name}
                  width={index === 0 ? 720 : 96}
                  height={index === 0 ? 850 : 96}
                  sizes={index === 0 ? "(min-width: 960px) 360px, 92vw" : "64px"}
                />
                {shouldDisplayProductBrand(product.brand.name) ? <span>{product.brand.name}</span> : null}
                <strong>{product.name}</strong>
                <small>{displayPriceLabel(product)}</small>
              </IntentLink>
            ))}
          </HomeShowcase>
        ) : null}
        <dl className="hero-stats">
          {stats.map((item) => (
            <div key={item.label}>
              <dt>{item.value}</dt>
              <dd>{item.label}</dd>
            </div>
          ))}
        </dl>
      </section>

      <aside className="rg-assurance" aria-label="Condições de compra no atacado">
        <div><Package aria-hidden /><div><strong>Embalagem fechada</strong><span>Confira a quantidade em cada item.</span></div></div>
        <div><ShoppingBag aria-hidden /><div><strong>Pedido mínimo de {money(siteConfig.wholesale.minimumOrderCents)}</strong><span>Combine produtos de várias marcas.</span></div></div>
        <div><Truck aria-hidden /><div><strong>{siteConfig.wholesale.nationalDeliveryLabel}</strong><span>{combinedFreightCopy ? "Consulte o frete pelo CEP no carrinho." : "Frete calculado e pago à parte."}</span></div></div>
      </aside>

      <section className="section shelf-section home-first-shelf">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Compra rápida</p>
            <h2>Produtos em destaque</h2>
          </div>
          <IntentLink className="rg-all-link" href="/categoria/all">
            Ver catálogo <ArrowRight size={18} aria-hidden />
          </IntentLink>
        </div>
        <div className="rg-home-shortcuts">
          {siteConfig.homePromotions.quickActions.map((action, index) => {
            const Icon = [Tags, ArrowDownNarrowWide, Package, ClipboardList][index] ?? Tags;
            return (
              <IntentLink href={action.href} key={action.label} title={action.description}>
                <Icon size={17} aria-hidden /> {action.label}
                <small className="rg-visually-hidden">{action.description}</small>
              </IntentLink>
            );
          })}
          <ShoppingEntry selection inline />
          <ShoppingEntry recent inline />
        </div>
        <ContinuousSwitch />
        <div className="product-grid">
          {products.map((product) => (
            <ProductCard product={product} whatsappPhone={storeProfile.whatsapp} key={product.slug} cardLayout="home" />
          ))}
        </div>
      </section>

      <HomeRecentShelf />

      <section className="home-trust-section" aria-label="Loja confiável">
        <StoreTrustSignals
          signals={homeTrustSignals}
          title="Atendimento e informações da loja"
          compact
          showLink={false}
        />
        <div className="home-trust-shortcuts">
          <IntentLink href="/informacoes-da-loja">Dados da loja</IntentLink>
          <IntentLink href="/entrega">Entrega e retirada</IntentLink>
          <IntentLink href="/trocas-e-devolucoes">Trocas</IntentLink>
          <WhatsAppLink href={whatsappHref}>WhatsApp</WhatsAppLink>
        </div>
      </section>

      {guideArticles.length ? (
        <section className="section guide-home-section">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Guias</p>
              <h2>Conteudo rapido para comprar melhor</h2>
            </div>
            <IntentLink className="button secondary" href="/guias">
              Ver guias
            </IntentLink>
          </div>
          <div className="guide-card-grid compact">
            {guideArticles.map((article) => (
              <IntentLink className="guide-card" href={`/guias/${article.slug}`} key={article.slug}>
                <span className="guide-card-media">
                  {article.coverImage ? (
                    <OptimizedProductImage
                      src={article.coverImage}
                      alt={article.coverImageAlt || article.title}
                      fill
                      sizes="(min-width: 1440px) 416px, (min-width: 680px) 30vw, 104px"
                    />
                  ) : (
                    <span className="guide-card-placeholder">RG</span>
                  )}
                </span>
                <span className="eyebrow">Guia de compra</span>
                <strong>{article.title}</strong>
                <small>{article.excerpt}</small>
              </IntentLink>
            ))}
          </div>
        </section>
      ) : null}

      <section className="section">
        <div className="section-heading">
          <p className="eyebrow">{siteConfig.homeSections.categoriesEyebrow}</p>
          <h2>{siteConfig.homeSections.categoriesTitle}</h2>
        </div>
        <div className="category-grid">
          {categories.map((category) => (
            <IntentLink className="category-tile" href={`/categoria/${category.slug}`} key={category.slug}>
              <span>{category.label}</span>
              <small>{category.note}</small>
            </IntentLink>
          ))}
        </div>
      </section>

      <section className="section wholesale-band">
        <div>
          <p className="eyebrow">{siteConfig.homePromotions.wholesaleBand.eyebrow}</p>
          <h2>{siteConfig.homePromotions.wholesaleBand.title}</h2>
          <p>{siteConfig.homePromotions.wholesaleBand.body}</p>
          <div className="hero-actions">
            <IntentLink className="button primary" href="/categoria/all">
              {siteConfig.homePromotions.wholesaleBand.primaryCta}
            </IntentLink>
            <WhatsAppLink className="button whatsapp" href={whatsappHref}>
              {siteConfig.homePromotions.wholesaleBand.secondaryCta}
            </WhatsAppLink>
          </div>
        </div>
        <ul className="service-list">
          {wholesaleBandTrustPoints.map((point) => (
            <li key={point}>{point}</li>
          ))}
          {wholesaleBandDeliveryModes.map((mode) => (
            <li key={mode}>{mode}</li>
          ))}
        </ul>
      </section>

      <section className="section split-band brand-market">
        <div>
          <p className="eyebrow">{siteConfig.homeSections.brandsEyebrow}</p>
          <h2>{siteConfig.homeSections.brandsTitle}</h2>
          <IntentLink className="brand-market-link" href="/marcas">
            Ver todas as marcas
          </IntentLink>
        </div>
        <div className="brand-row">
          {brands.map((brand) => (
            <IntentLink className="brand-chip" href={`/marcas/${brand.slug}`} key={brand.slug}>
              <span>{brand.logo}</span>
              <strong>{brand.name}</strong>
            </IntentLink>
          ))}
        </div>
      </section>

      </HomeRecentProvider>
    </StoreShell>
  );
}
