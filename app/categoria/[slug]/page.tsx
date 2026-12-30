import { isMissingBrand } from "@/lib/display-text";
import { INVENTORY_MANAGEMENT_ENABLED } from "@/lib/inventory-policy";
import type { Metadata } from "next";
import { IntentLink } from "@/components/IntentLink";
import { notFound } from "next/navigation";
import { ProductCard } from "@/components/ProductCard";
import { CatalogPagePicker } from "@/components/CatalogPagePicker";
import { ContinuousSwitch } from "@/components/StoreEnhancements";
import { SearchResultTracker } from "@/components/SearchResultTracker";
import { StoreShell } from "@/components/StoreShell";
import { StructuredData } from "@/components/StructuredData";
import { WhatsAppLink } from "@/components/WhatsAppLink";
import {
  CATALOG_PAGE_SIZE,
  emptyCatalogSuggestion,
  getBrandOptionsForCategory,
  getCategories,
  getProductAvailabilityCounts,
  getProductCount,
  getProductPage,
  getSubcategoryOptionsForCategory
} from "@/lib/catalog";
import {
  breadcrumbJsonLd,
  catalogIndexing,
  categoryIntroText,
  categoryMetaDescription,
  categoryMetadataTitle,
  itemListJsonLd,
  noIndexMetadata,
  storefrontMetadata
} from "@/lib/seo";
import { siteConfig, wholesaleMinimumOrderLabel } from "@/lib/site-config";
import { choiceUnit } from "@/lib/catalog-boxes";
import { hasStoreSalesLot } from "@/lib/store-sales-lot";
import { getStoreProfile } from "@/lib/store-profile";
import { buildCatalogWhatsAppHref } from "@/lib/whatsapp";
import { catalogPriceRanges, parseCatalogPriceRange, type CatalogPriceRange } from "@/lib/catalog-price-range";
import { catalogSortLabels } from "@/lib/catalog-price-order";

type PageProps = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const stockLabels: Record<string, string> = {
  all: "Todos",
  ready: "Em estoque",
  out: "Sem estoque"
};

function value(input: string | string[] | undefined) {
  return Array.isArray(input) ? input[0] : input;
}

function safeSort(value: string) {
  return Object.hasOwn(catalogSortLabels, value) ? value as keyof typeof catalogSortLabels : "featured";
}

function safeStock(value: string) {
  if (!INVENTORY_MANAGEMENT_ENABLED) return "all";
  return stockLabels[value] ? value : "all";
}

function brandFilter(input: string | string[] | undefined) {
  const name = value(input);
  return name && !isMissingBrand(name) ? name : "all";
}

function safePage(value: string | undefined) {
  const page = Number(value || "1");
  if (!Number.isFinite(page) || page < 1) return 1;
  return Math.floor(page);
}

function catalogHref(categorySlug: string, params: Record<string, string | undefined>) {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, item]) => {
    if (!item || (["brand", "stock", "price"].includes(key) && item === "all") ||
        (key === "sort" && item === "featured") || (key === "page" && item === "1")) return;
    search.set(key, item);
  });
  const query = search.toString();
  return `/categoria/${categorySlug}${query ? `?${query}` : ""}`;
}

async function categorySeoContext(slug: string) {
  const [categories, productCount] = await Promise.all([getCategories(), getProductCount({ categorySlug: slug })]);
  const currentCategory = categories.find((category) => category.slug === slug);
  const label = slug === "all" ? "Todas as categorias" : currentCategory?.label || "Categoria";
  return { categories, productCount, currentCategory, label };
}

export async function generateMetadata({ params, searchParams }: PageProps): Promise<Metadata> {
  const [{ slug }, queryParams] = await Promise.all([params, searchParams]);
  const categorySlug = slug || "all";
  const { currentCategory, label, productCount } = await categorySeoContext(categorySlug);
  if (categorySlug !== "all" && !currentCategory) {
    return noIndexMetadata("Categoria", "Categoria RosaGiro indisponível.");
  }
  const path = `/categoria/${categorySlug}`;
  const isAllCategory = categorySlug === "all";
  const page = safePage(value(queryParams.page));
  const indexing = catalogIndexing({
    path,
    page,
    query: value(queryParams.q)?.trim() || "",
    brand: brandFilter(queryParams.brand),
    subcategory: value(queryParams.subcategory),
    stockFilter: safeStock(value(queryParams.stock) || "all"),
    priceRange: parseCatalogPriceRange(value(queryParams.price)),
    sort: safeSort(value(queryParams.sort) || "featured"),
    totalPages: Math.ceil(productCount / CATALOG_PAGE_SIZE)
  });
  const metadata = storefrontMetadata({
    title: categoryMetadataTitle(label, isAllCategory, page),
    description: categoryMetaDescription(label, productCount, isAllCategory, page),
    path: indexing.canonicalPath
  });

  if (!indexing.shouldNoIndex) return metadata;
  return {
    ...metadata,
    robots: {
      index: false,
      follow: true
    }
  };
}

function SortOptions() {
  return Object.entries(catalogSortLabels).map(([sort, label]) => <option key={sort} value={sort}>{label}</option>);
}

function FilterFields({
  brand,
  brandOptions,
  subcategory,
  subcategoryOptions,
  query,
  sort,
  stockFilter,
  priceRange
}: {
  brand: string;
  brandOptions: string[];
  subcategory?: string;
  subcategoryOptions: Array<{ value: string; label: string }>;
  query: string;
  sort: string;
  stockFilter: string;
  priceRange: CatalogPriceRange;
}) {
  return (
    <>
      <label>
        Buscar
        <input name="q" defaultValue={query} placeholder="Nome, marca ou código" />
      </label>
      {subcategoryOptions.length > 1 || subcategory ? (
        <label>
          Subcategoria
          <select name="subcategory" defaultValue={subcategory || ""}>
            <option value="">Todas</option>
            {subcategoryOptions.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      ) : null}
      <label>
        Marca
        <select name="brand" defaultValue={brand}>
          <option value="all">Todas</option>
          {brandOptions.map((brandName) => (
            <option value={brandName} key={brandName}>
              {brandName}
            </option>
          ))}
        </select>
      </label>
      <label>
        Preço por unidade
        <select key={priceRange} name="price" defaultValue={priceRange}>
          <option value="all">Todas as faixas</option>
          {Object.entries(catalogPriceRanges).map(([range, { label }]) => (
            <option key={range} value={range}>{label}</option>
          ))}
        </select>
      </label>
      {INVENTORY_MANAGEMENT_ENABLED ? (
      <label>
        Disponibilidade
        <select name="stock" defaultValue={stockFilter}>
          <option value="all">Todos</option>
          <option value="ready">Em estoque</option>
          <option value="out">Sem estoque</option>
        </select>
      </label>
      ) : null}
      <label>
        Ordenar
        <select name="sort" defaultValue={sort}>
          <SortOptions />
        </select>
      </label>
      <button className="button primary wide" type="submit">
        Aplicar filtros
      </button>
    </>
  );
}

function CatalogPagination({
  categorySlug,
  page,
  totalPages,
  query,
  brand,
  subcategory,
  stockFilter,
  priceRange,
  sort
}: {
  categorySlug: string;
  page: number;
  totalPages: number;
  query: string;
  brand: string;
  subcategory?: string;
  stockFilter: string;
  priceRange: CatalogPriceRange;
  sort: string;
}) {
  if (totalPages <= 1) return null;

  const previousPage = Math.max(1, page - 1);
  const nextPage = Math.min(totalPages, page + 1);
  const startPage = Math.max(1, page - 2);
  const endPage = Math.min(totalPages, page + 2);
  const pages = Array.from({ length: endPage - startPage + 1 }, (_, index) => startPage + index);
  const hrefForPage = (targetPage: number) =>
    catalogHref(categorySlug, {
      q: query,
      brand,
      subcategory,
      stock: stockFilter,
      price: priceRange,
      sort,
      page: String(targetPage)
    });
  const pageOptions = Array.from({ length: totalPages }, (_, index) => {
    const targetPage = index + 1;
    return { href: hrefForPage(targetPage), page: targetPage };
  });
  const hasHiddenPages = startPage > 1 || endPage < totalPages;

  return (
    <nav className="catalog-pagination" aria-label="Paginação do catálogo">
      <IntentLink className={page === 1 ? "disabled" : ""} href={hrefForPage(previousPage)} aria-disabled={page === 1}>
        Anterior
      </IntentLink>
      <div>
        {pages.map((item) => (
          <IntentLink
            className={item === page ? "active" : ""}
            href={hrefForPage(item)}
            key={item}
            aria-current={item === page ? "page" : undefined}
            aria-label={`Ir para a página ${item}`}
          >
            {item}
          </IntentLink>
        ))}
        {hasHiddenPages ? <CatalogPagePicker currentPage={page} totalPages={totalPages} pages={pageOptions} /> : null}
      </div>
      <IntentLink className={page === totalPages ? "disabled" : ""} href={hrefForPage(nextPage)} aria-disabled={page === totalPages}>
        Próxima
      </IntentLink>
    </nav>
  );
}

export default async function CategoryPage({ params, searchParams }: PageProps) {
  const [{ slug }, queryParams] = await Promise.all([params, searchParams]);
  const categorySlug = slug || "all";
  const brand = brandFilter(queryParams.brand);
  const query = value(queryParams.q)?.trim() || "";
  const sort = safeSort(value(queryParams.sort) || "featured");
  const stockFilter = safeStock(value(queryParams.stock) || "all");
  const priceRange = parseCatalogPriceRange(value(queryParams.price));
  const page = safePage(value(queryParams.page));
  const [categories, brandOptions, subcategoryOptions, storeProfile] = await Promise.all([
    getCategories(),
    getBrandOptionsForCategory(categorySlug),
    getSubcategoryOptionsForCategory(categorySlug),
    getStoreProfile()
  ]);
  const selectedSubcategory = subcategoryOptions.find((option) => option.value === value(queryParams.subcategory));
  const subcategory = selectedSubcategory?.value;
  const searchFilters = { categorySlug, subcategory, brandName: brand, query };
  const [productPage, availabilityCounts] = await Promise.all([
    getProductPage({ ...searchFilters, sort, stockFilter, priceRange, page, pageSize: CATALOG_PAGE_SIZE }),
    INVENTORY_MANAGEMENT_ENABLED ? getProductAvailabilityCounts(searchFilters) : null
  ]);
  const { products, total, totalPages } = productPage;
  if (page > Math.max(1, totalPages)) notFound();
  const currentCategory = categories.find((category) => category.slug === categorySlug);
  const categoryLabel = categorySlug === "all" ? "Todas as categorias" : currentCategory?.label || "Categoria";
  const isAllCategory = categorySlug === "all";
  const categoryTitle = categoryMetadataTitle(categoryLabel, isAllCategory);
  const categoryIntro = categoryIntroText(categoryLabel, total, isAllCategory);
  const whatsappHref = buildCatalogWhatsAppHref(categoryLabel, total, storeProfile.whatsapp);
  const sortLabel = catalogSortLabels[sort];
  const clearHref = catalogHref(categorySlug, {});
  const currentFilters = { q: query, brand, subcategory, stock: stockFilter, price: priceRange, sort };
  const correction = total === 0 && query
    ? await emptyCatalogSuggestion(query).catch(() => undefined)
    : undefined;
  const categoryHref = (slug: string) => catalogHref(slug, { ...currentFilters, subcategory: slug === categorySlug ? subcategory : undefined });
  const filterFields = { brand, brandOptions, subcategory, subcategoryOptions, query, sort, stockFilter, priceRange };
  const activeFilters = [
    query ? { key: "q", label: `Busca: ${query}`, href: catalogHref(categorySlug, { ...currentFilters, q: undefined }) } : null,
    brand !== "all" ? { key: "brand", label: `Marca: ${brand}`, href: catalogHref(categorySlug, { ...currentFilters, brand: undefined }) } : null,
    selectedSubcategory ? { key: "subcategory", label: selectedSubcategory.label, href: catalogHref(categorySlug, { ...currentFilters, subcategory: undefined }) } : null,
    stockFilter !== "all" ? { key: "stock", label: stockLabels[stockFilter], href: catalogHref(categorySlug, { ...currentFilters, stock: undefined }) } : null,
    priceRange !== "all" ? { key: "price", label: catalogPriceRanges[priceRange].label, href: catalogHref(categorySlug, { ...currentFilters, price: undefined }) } : null
  ].filter((item): item is { key: string; label: string; href: string } => Boolean(item));
  const filterCount = activeFilters.length;
  const rostoLanding = categorySlug === "rosto" && page === 1 && filterCount === 0 && sort === "featured";
  const productCountLabel = filterCount ? "Produtos encontrados" : "Produtos no catálogo";

  return (
    <StoreShell categories={categories}>
      {query.trim() ? <SearchResultTracker found={total > 0} /> : null}
      <StructuredData
        data={[
          breadcrumbJsonLd([
            { name: "Início", path: "/" },
            { name: "Catálogo", path: "/categoria/all" },
            { name: categoryLabel, path: `/categoria/${categorySlug}` }
          ]),
          itemListJsonLd(products.map((product) => ({ name: product.name, path: `/produto/${product.slug}` })))
        ]}
      />
      <section className="catalog-header" data-rosto-landing={rostoLanding || undefined}>
        <p className="eyebrow">Catálogo</p>
        <h1>{categoryTitle}</h1>
        <p>
          {categoryIntro}
          {rostoLanding ? (
            <> Veja <IntentLink className="catalog-guide-link" href="/guias/como-montar-pedido-misto-atacado">
              como montar um pedido misto no atacado
            </IntentLink>.</>
          ) : null}
        </p>
        <form className="catalog-quick-search" action={`/categoria/${categorySlug}`}>
          <input
            name="q"
            defaultValue={query}
            placeholder="Produto, marca ou código"
            aria-label="Buscar produto, marca ou código"
          />
          <input type="hidden" name="brand" value={brand} />
          {subcategory ? <input type="hidden" name="subcategory" value={subcategory} /> : null}
          <input type="hidden" name="stock" value={stockFilter} />
          <input type="hidden" name="price" value={priceRange} />
          <input type="hidden" name="sort" value={sort} />
          <button className="button primary" type="submit">
            Buscar
          </button>
        </form>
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
        <div className="catalog-summary-strip" aria-label="Resumo de compra da categoria">
          <span>
            <strong>{availabilityCounts?.ready ?? total}</strong>
            {availabilityCounts ? "Em estoque" : productCountLabel}
          </span>
          <span>
            <strong>{brandOptions.length}</strong>
            Marcas
          </span>
          {availabilityCounts ? (
          <span>
            <strong>{availabilityCounts.out}</strong>
            Sem estoque
          </span>
          ) : null}
          <span>
            <strong>{siteConfig.productConversion.cardMinimumHint}</strong>
            Compra mínima
          </span>
        </div>
      </section>

      <section className="catalog-layout">
        <div className="catalog-filter-topbar" aria-label="Filtros e ordenação do catálogo">
          <details>
            <summary>
              <span>Filtrar</span>
              {filterCount ? <strong>{filterCount}</strong> : null}
            </summary>
            <div className="filter-drawer-panel">
              <div className="filter-drawer-heading">
                <div>
                  <span>Filtros</span>
                  <strong>Encontrar produto</strong>
                </div>
                <small>{total} produtos</small>
              </div>
              <p>{siteConfig.mobilePurchase.filterHint}</p>
              <form className="filters" action={`/categoria/${categorySlug}`}>
                <FilterFields {...filterFields} />
                <IntentLink className="button secondary wide" href={clearHref}>
                  Limpar
                </IntentLink>
              </form>
            </div>
          </details>
          <form className="catalog-sort-form" action={`/categoria/${categorySlug}`}>
            <input type="hidden" name="q" value={query} />
            <input type="hidden" name="brand" value={brand} />
            {subcategory ? <input type="hidden" name="subcategory" value={subcategory} /> : null}
            <input type="hidden" name="stock" value={stockFilter} />
            <input type="hidden" name="price" value={priceRange} />
            <label>
              <span>Ordenar</span>
              <select name="sort" defaultValue={sort}>
                <SortOptions />
              </select>
            </label>
            <button className="button secondary" type="submit">
              Aplicar
            </button>
          </form>
        </div>
        <form className="filters desktop-filters" action={`/categoria/${categorySlug}`}>
          <FilterFields {...filterFields} />
          <IntentLink className="button secondary wide" href={clearHref}>
            Limpar filtros
          </IntentLink>
        </form>
        <div>
          <h2 className="catalog-results-title">
            {isAllCategory
              ? "Produtos do catálogo"
              : `Produtos da categoria ${categoryLabel}`}
          </h2>
          <div className="catalog-results-bar">
            <div>
              <strong>{total} {total === 1 ? "produto encontrado" : "produtos encontrados"}</strong>
              <span>
                Página {productPage.page} de {totalPages} / Ordenado por {sortLabel}
              </span>
            </div>
            {activeFilters.length ? (
              <div className="active-filter-chips" aria-label="Filtros ativos">
                {activeFilters.map((filter) => (
                  <IntentLink href={filter.href} key={filter.key}>
                    {filter.label} x
                  </IntentLink>
                ))}
                <IntentLink className="clear-all" href={clearHref}>
                  Limpar tudo
                </IntentLink>
              </div>
            ) : (
              <span className="catalog-result-hint">Filtre por marca ou preço por unidade.</span>
            )}
          </div>
          <div className="category-pills">
            <IntentLink className={categorySlug === "all" ? "active" : ""} href={categoryHref("all")}>
              Tudo
            </IntentLink>
            {categories.map((category) => (
              <IntentLink
                className={categorySlug === category.slug ? "active" : ""}
                href={categoryHref(category.slug)}
                key={category.slug}
              >
                {category.label}
              </IntentLink>
            ))}
          </div>
          <ContinuousSwitch />
          <div className="product-grid">
            {products.length ? (
              products.map((product) => <ProductCard product={product} whatsappPhone={storeProfile.whatsapp} key={product.slug} cardLayout="catalog" />)
            ) : (
              <div className="empty-state">
                <strong>Nenhum produto encontrado</strong>
                {correction ? (
                  <p>
                    <IntentLink className="catalog-guide-link" href={catalogHref(categorySlug, { ...currentFilters, q: correction })}>
                      Você quis dizer {correction}?
                    </IntentLink>
                  </p>
                ) : null}
                <p>{query
                  ? "Confira o código completo, incluindo a variação, tente o nome do produto ou limpe os filtros."
                  : "Tente mudar a marca, a subcategoria ou limpar os filtros."}</p>
                <div className="empty-actions">
                  <IntentLink className="button secondary" href={clearHref}>
                    Limpar filtros
                  </IntentLink>
                  <IntentLink className="button primary" href="/promocoes">
                    Ver destaques
                  </IntentLink>
                </div>
              </div>
            )}
          </div>
          <CatalogPagination
            brand={brand}
            categorySlug={categorySlug}
            page={productPage.page}
            query={query}
            sort={sort}
            stockFilter={stockFilter}
            subcategory={subcategory}
            priceRange={priceRange}
            totalPages={totalPages}
          />
        </div>
      </section>
    </StoreShell>
  );
}
