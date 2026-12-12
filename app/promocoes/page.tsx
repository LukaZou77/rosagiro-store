import type { Metadata } from "next";
import { IntentLink } from "@/components/IntentLink";
import { CatalogPagePicker } from "@/components/CatalogPagePicker";
import { ProductCard } from "@/components/ProductCard";
import { StoreShell } from "@/components/StoreShell";
import { getCategories, getPromotionPage } from "@/lib/catalog";
import { storefrontMetadata } from "@/lib/seo";
import { getStoreProfile } from "@/lib/store-profile";

export const metadata: Metadata = storefrontMetadata({
  title: "Ofertas",
  description: "Ofertas em embalagens de produtos de beleza no atacado.",
  path: "/promocoes"
});

export default async function PromotionsPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const query = typeof params.q === "string" ? params.q.trim().slice(0, 80) : "";
  const requestedPage = typeof params.page === "string" ? Number(params.page) : 1;
  const [categories, result, storeProfile] = await Promise.all([
    getCategories(), getPromotionPage(Number.isFinite(requestedPage) ? requestedPage : 1, query), getStoreProfile()
  ]);
  const hrefForPage = (page: number) => {
    const search = new URLSearchParams();
    if (query) search.set("q", query);
    if (page > 1) search.set("page", String(page));
    const suffix = search.toString();
    return `/promocoes${suffix ? `?${suffix}` : ""}`;
  };

  return (
    <StoreShell categories={categories}>
      <section className="section">
        <div className="offers-heading">
          <div>
            <p className="eyebrow">RosaGiro atacado</p>
            <h1>Ofertas</h1>
            <p>Confira os preços especiais por embalagem.</p>
          </div>
          <form action="/promocoes" className="offers-search" role="search">
            <label htmlFor="offers-query">Buscar ofertas</label>
            <div>
              <input id="offers-query" name="q" defaultValue={query} placeholder="Nome ou marca" />
              <button className="button primary" type="submit">Buscar</button>
            </div>
          </form>
        </div>
        {result.products.length ? (
          <>
            <p>{result.total} {result.total === 1 ? "oferta encontrada" : "ofertas encontradas"}</p>
            <div className="product-grid">
              {result.products.map((product) => <ProductCard product={product} whatsappPhone={storeProfile.whatsapp} key={product.slug} />)}
            </div>
            {result.totalPages > 1 ? (
              <nav className="catalog-pagination" aria-label="Paginação das ofertas">
                {result.page > 1 ? <IntentLink href={hrefForPage(result.page - 1)}>Anterior</IntentLink> : <span className="disabled" aria-disabled="true">Anterior</span>}
                <div><CatalogPagePicker currentPage={result.page} totalPages={result.totalPages} pages={Array.from({ length: result.totalPages }, (_, index) => ({ page: index + 1, href: hrefForPage(index + 1) }))} /></div>
                {result.page < result.totalPages ? <IntentLink href={hrefForPage(result.page + 1)}>Próxima</IntentLink> : <span className="disabled" aria-disabled="true">Próxima</span>}
              </nav>
            ) : null}
          </>
        ) : (
          <div className="empty-state">
            <h2>Nenhuma oferta encontrada</h2>
            <p>{query ? "Tente outra busca ou conheça nosso catálogo." : "Confira os demais produtos do nosso catálogo."}</p>
            <IntentLink className="button primary" href="/categoria/all">Ver catálogo</IntentLink>
          </div>
        )}
      </section>
    </StoreShell>
  );
}
