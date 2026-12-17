import { shouldDisplayProductBrand } from "@/lib/display-text";
import type { Metadata } from "next";
import Link from "next/link";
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
  const heroProduct = featuredProducts[0] || products[0];
  const secondaryDeals = (featuredProducts.length > 1 ? featuredProducts.slice(1) : products.filter((product) => product.slug !== heroProduct?.slug)).slice(0, 2);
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
      <section className="hero promo-hero">
        <div className="hero-copy">
          <p className="eyebrow">{siteConfig.hero.eyebrow}</p>
          <h1>{siteConfig.hero.title}</h1>
          <p>{siteConfig.hero.body}</p>
        </div>
        <div className="hero-shop-actions">
          <form className="home-search" action="/categoria/all">
            <label htmlFor="home-search-input">Buscar no catálogo</label>
            <div>
              <input id="home-search-input" name="q" placeholder={siteConfig.homePromotions.searchPlaceholder} />
              <button className="button primary" type="submit">
                Buscar
              </button>
            </div>
          </form>
          <div className="hero-actions">
            <Link className="button primary" href="/categoria/all">
              {siteConfig.hero.primaryCta}
            </Link>
            <Link className="button secondary" href="/promocoes">
              Ver ofertas
            </Link>
          </div>
          <div className="home-quick-links" aria-label="Atalhos para comprar por categoria">
            <span>Comprar por:</span>
            {quickCategories.map((category) => (
              <IntentLink href={`/categoria/${category.slug}`} key={category.slug}>
                {category.label}
              </IntentLink>
            ))}
            <Link href="/marcas">Marcas</Link>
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
        <div className="hero-commerce-panel" aria-label="Produtos em destaque">
          <div className="panel-heading">
            <p className="eyebrow">No catálogo</p>
            <strong>Destaques e campeões de venda</strong>
          </div>
          {heroProduct ? (
            <IntentLink className="hero-product" href={`/produto/${heroProduct.slug}`} aria-label="Produto em destaque">
              <OptimizedProductImage
                src={heroProduct.image}
                alt={heroProduct.name}
                width={720}
                height={850}
                sizes="(min-width: 960px) 360px, 92vw"
              />
              {shouldDisplayProductBrand(heroProduct.brand.name) ? <span>{heroProduct.brand.name}</span> : null}
              <strong>{heroProduct.name}</strong>
              <small>{displayPriceLabel(heroProduct)}</small>
            </IntentLink>
          ) : null}
          <div className="deal-list">
            {secondaryDeals.map((product) => (
              <IntentLink href={`/produto/${product.slug}`} key={product.slug}>
                <OptimizedProductImage
                  src={product.image}
                  alt={product.name}
                  width={96}
                  height={96}
                  sizes="64px"
                />
                <span>
                  <strong>{product.name}</strong>
                  {shouldDisplayProductBrand(product.brand.name) ? <small>{product.brand.name}</small> : null}
                </span>
                <b>{displayPriceLabel(product)}</b>
              </IntentLink>
            ))}
          </div>
        </div>
        <dl className="hero-stats">
          {stats.map((item) => (
            <div key={item.label}>
              <dt>{item.value}</dt>
              <dd>{item.label}</dd>
            </div>
          ))}
        </dl>
      </section>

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

      <section className="section shelf-section home-first-shelf">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Compra rápida</p>
            <h2>Produtos em destaque</h2>
          </div>
          <Link className="button secondary" href="/categoria/all">
            Ver catálogo
          </Link>
        </div>
        <div className="product-grid">
          {products.map((product) => (
            <ProductCard product={product} whatsappPhone={storeProfile.whatsapp} key={product.slug} cardLayout="home" />
          ))}
        </div>
      </section>

      <section className="section quick-action-section">
        <div className="quick-action-grid">
          {siteConfig.homePromotions.quickActions.map((action) => (
            <IntentLink className="quick-action" href={action.href} key={action.label}>
              <span>{action.label}</span>
              <small>{action.description}</small>
            </IntentLink>
          ))}
        </div>
      </section>

      {guideArticles.length ? (
        <section className="section guide-home-section">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Guias</p>
              <h2>Conteudo rapido para comprar melhor</h2>
            </div>
            <Link className="button secondary" href="/guias">
              Ver guias
            </Link>
          </div>
          <div className="guide-card-grid compact">
            {guideArticles.map((article) => (
              <Link className="guide-card" href={`/guias/${article.slug}`} key={article.slug}>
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
              </Link>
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
            <Link className="button primary" href="/categoria/all">
              {siteConfig.homePromotions.wholesaleBand.primaryCta}
            </Link>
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
          <Link className="brand-market-link" href="/marcas">
            Ver todas as marcas
          </Link>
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

    </StoreShell>
  );
}
