import type { Metadata } from "next";
import { IntentLink } from "@/components/IntentLink";
import { notFound } from "next/navigation";
import { ProductCard } from "@/components/ProductCard";
import { CatalogPagePicker } from "@/components/CatalogPagePicker";
import { StoreShell } from "@/components/StoreShell";
import { StructuredData } from "@/components/StructuredData";
import { WhatsAppLink } from "@/components/WhatsAppLink";
import { CATALOG_PAGE_SIZE, getActiveBrandSummary, getCategories, getProduct, getProductPage } from "@/lib/catalog";
import { isisMousseLink } from "@/lib/isis-mousse-link";
import {
  MIN_INDEXABLE_BRAND_PRODUCTS,
  brandIntroText,
  brandMetaDescription,
  brandMetadataTitle,
  breadcrumbJsonLd,
  catalogIndexing,
  itemListJsonLd,
  noIndexMetadata,
  storefrontMetadata
} from "@/lib/seo";
import { siteConfig, wholesaleMinimumOrderLabel } from "@/lib/site-config";
import { choiceUnit } from "@/lib/catalog-boxes";
import { hasStoreSalesLot } from "@/lib/store-sales-lot";
import { getStoreProfile } from "@/lib/store-profile";
import { buildGeneralWhatsAppHref } from "@/lib/whatsapp";

type PageProps = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function value(input: string | string[] | undefined) {
  return Array.isArray(input) ? input[0] || "" : input || "";
}

function safePage(input: string) {
  const parsed = Number.parseInt(input || "1", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

function brandPageHref(slug: string, page: number) {
  return page > 1 ? `/marcas/${slug}?page=${page}` : `/marcas/${slug}`;
}

export async function generateMetadata({ params, searchParams }: PageProps): Promise<Metadata> {
  const [{ slug }, queryParams] = await Promise.all([params, searchParams]);
  const brand = await getActiveBrandSummary(slug);
  if (!brand) return noIndexMetadata("Marca", "Marca não encontrada no catálogo RosaGiro.");

  const page = safePage(value(queryParams.page));
  const path = `/marcas/${brand.slug}`;
  const indexing = catalogIndexing({
    path,
    page,
    query: "",
    brand: "all",
    stockFilter: "all",
    sort: "featured",
    totalPages: Math.ceil(brand.productCount / CATALOG_PAGE_SIZE)
  });
  const metadata = storefrontMetadata({
    title: brandMetadataTitle(brand.name, page),
    description: brandMetaDescription(brand.name, brand.productCount, page),
    path: indexing.canonicalPath
  });

  if (!indexing.shouldNoIndex && brand.productCount >= MIN_INDEXABLE_BRAND_PRODUCTS) return metadata;
  return {
    ...metadata,
    robots: {
      index: false,
      follow: true
    }
  };
}

function BrandPagination({ slug, page, totalPages }: { slug: string; page: number; totalPages: number }) {
  if (totalPages <= 1) return null;

  const startPage = Math.max(1, page - 2);
  const endPage = Math.min(totalPages, page + 2);
  const pages = Array.from({ length: endPage - startPage + 1 }, (_, index) => startPage + index);
  const pageOptions = Array.from({ length: totalPages }, (_, index) => {
    const targetPage = index + 1;
    return { href: brandPageHref(slug, targetPage), page: targetPage };
  });
  const hasHiddenPages = startPage > 1 || endPage < totalPages;

  return (
    <nav className="catalog-pagination" aria-label="Paginação dos produtos da marca">
      {page === 1 ? (
        <span className="disabled">Anterior</span>
      ) : (
        <IntentLink href={brandPageHref(slug, page - 1)}>Anterior</IntentLink>
      )}
      <div>
        {pages.map((item) => (
          <IntentLink
            className={item === page ? "active" : ""}
            href={brandPageHref(slug, item)}
            key={item}
            aria-current={item === page ? "page" : undefined}
          >
            {item}
          </IntentLink>
        ))}
        {hasHiddenPages ? <CatalogPagePicker currentPage={page} totalPages={totalPages} pages={pageOptions} /> : null}
      </div>
      {page === totalPages ? (
        <span className="disabled">Próxima</span>
      ) : (
        <IntentLink href={brandPageHref(slug, page + 1)}>Próxima</IntentLink>
      )}
    </nav>
  );
}

export default async function BrandPage({ params, searchParams }: PageProps) {
  const [{ slug }, queryParams] = await Promise.all([params, searchParams]);
  const requestedPage = safePage(value(queryParams.page));
  const brand = await getActiveBrandSummary(slug);
  if (!brand) notFound();

  const [categories, productPage, storeProfile] = await Promise.all([
    getCategories(),
    getProductPage({ brandName: brand.name, page: requestedPage, pageSize: CATALOG_PAGE_SIZE }),
    getStoreProfile()
  ]);
  if (requestedPage > Math.max(1, productPage.totalPages)) notFound();

  const intro = brandIntroText(brand.name, productPage.total);
  const mousseHref = await isisMousseLink(brand.slug, requestedPage, productPage.products, getProduct);
  const whatsappHref = buildGeneralWhatsAppHref(storeProfile.whatsapp);

  return (
    <StoreShell categories={categories}>
      <StructuredData
        data={[
          breadcrumbJsonLd([
            { name: "Início", path: "/" },
            { name: "Marcas", path: "/marcas" },
            { name: brand.name, path: `/marcas/${brand.slug}` }
          ]),
          itemListJsonLd(productPage.products.map((product) => ({ name: product.name, path: `/produto/${product.slug}` })))
        ]}
      />

      <section className="catalog-header brand-catalog-header">
        <IntentLink className="back-link" href="/marcas">
          Ver todas as marcas
        </IntentLink>
        <p className="eyebrow">Marca no atacado</p>
        <h1>{brand.name} no atacado para revenda</h1>
        <p>
          {intro}
          {mousseHref ? (
            <> Além da mousse IS1035, consulte a <IntentLink className="catalog-guide-link" href={mousseHref}>
              mousse de limpeza IS104 com ácido hialurônico
            </IntentLink>.</>
          ) : null}
        </p>
        <div className="catalog-service-bar">
          <span>{productPage.products.some(item => choiceUnit(item.slug))
            ? `Pedido mínimo ${wholesaleMinimumOrderLabel} para compras no atacado. Nos itens com opções, escolha a referência na página do produto. Respeite a quantidade indicada por caixa ou lote.`
            : hasStoreSalesLot(productPage.products)
            ? `Pedido mínimo ${wholesaleMinimumOrderLabel} para compras no atacado. Venda nas quantidades indicadas em cada produto, sem escolha de cores.`
            : siteConfig.wholesale.minimumOrderText}</span>
          <span>{siteConfig.wholesale.nationalDeliveryLabel}</span>
          <WhatsAppLink href={whatsappHref} className="service-whatsapp">
            {siteConfig.whatsapp.serviceLabel}
          </WhatsAppLink>
        </div>
        <div className="catalog-summary-strip" aria-label={`Resumo da marca ${brand.name}`}>
          <span>
            <strong>{productPage.total}</strong>
            Produtos
          </span>
          <span>
            <strong>{siteConfig.wholesale.minimumOrderShortLabel}</strong>
            Pedido mínimo
          </span>
          <span>
            <strong>Brasil</strong>
            Entrega por CEP
          </span>
          <span>
            <strong>Pix</strong>
            Pagamento
          </span>
        </div>
      </section>

      <section className="section brand-directory-section">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Produtos da marca</p>
            <h2>
              Produtos {brand.name}
              {productPage.page > 1 ? ` - página ${productPage.page}` : ""}
            </h2>
          </div>
          <p>
            {productPage.total} {productPage.total === 1 ? "produto disponível" : "produtos disponíveis"} no catálogo para{" "}
            {brand.slug === "alleva" && requestedPage === 1 ? (
              <IntentLink className="catalog-guide-link" href="/guias/como-montar-pedido-misto-atacado">
                combinar com outras marcas no mesmo pedido
              </IntentLink>
            ) : "combinar com outras marcas no mesmo pedido"}.
          </p>
        </div>

        <div className="product-grid">
          {productPage.products.map((product) => (
            <ProductCard product={product} whatsappPhone={storeProfile.whatsapp} key={product.slug} />
          ))}
        </div>
        <BrandPagination slug={brand.slug} page={productPage.page} totalPages={productPage.totalPages} />
      </section>
    </StoreShell>
  );
}
