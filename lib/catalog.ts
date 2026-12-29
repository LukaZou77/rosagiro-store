import { storefrontPhoto } from "./consultation-photos";
import { reviewedPackageDescription } from "./reviewed-package-label";
import { catalogReviewSlugs } from "@/lib/catalog-review";
import { replacementForBarcode, retiredProductSlugs } from "@/lib/catalog-redirects";
import { INVENTORY_MANAGEMENT_ENABLED } from "./inventory-policy";
import "server-only";
import { correctionFor, getStoreMatches } from "./store-search-server";

import { unstable_cache } from "next/cache";
import { cache } from "react";
import type { Prisma } from "@/src/generated/prisma/client";
import { SOURCE_CATALOG_CONSULTATION_STATUS } from "@/lib/source-catalog-product";
import { STOREFRONT_CATALOG_CACHE_TAG } from "@/lib/cache-tags";
import { cachedCatalogRead } from "@/lib/catalog-cache-read";
import { trackCacheRefresh } from "@/lib/cache-refresh";
import { prisma } from "@/lib/db";
import { BODY_AREA_CATEGORY_ORDER } from "@/lib/category-taxonomy";
import { customerDisplayText, isMissingBrand, isStorefrontBrand, productDisplayName } from "@/lib/display-text";
import { productCanonicalAliases, verifiedProductCanonicalSlug } from "@/lib/product-canonical";
import { type CatalogPriceRange } from "@/lib/catalog-price-range";
import { catalogPriceOrderedIds, isCatalogPriceSort } from "@/lib/catalog-price-order";
import { catalogCodeTerms, compareCatalogCodeMatches, promotionVariantSlugs, type CatalogCodeMatches } from "@/lib/catalog-code-search";
import { productPromotionPricing } from "@/lib/product-wholesale";

export type CatalogProduct = {
  id: string;
  slug: string;
  name: string;
  subcategory: string;
  priceCents: number;
  baseBoxPriceCents: number | null;
  baseBoxPieces: number | null;
  promotionEnabled?: boolean;
  promotionPackagePriceCents?: number | null;
  compareAtPriceCents: number | null;
  weightGrams: number | null;
  suggestedQuantity: number | null;
  kitRecommendation: string | null;
  wholesalePackage: string | null;
  validityNote: string | null;
  purchaseNote: string | null;
  image: string;
  gallery: string[];
  descriptionPt: string;
  benefits: string[];
  ingredients: string[];
  skinType: string;
  finish: string;
  volume: string;
  gtin: string | null;
  mpn: string | null;
  rating: number;
  reviewCount: number;
  stockStatus: string;
  badges: string[];
  active: boolean;
  brand: { slug: string; name: string; logo: string; origin: string; descriptionPt: string; featured: boolean };
  category: { slug: string; label: string; note: string };
  inventory: { quantity: number } | null;
  skus: Array<{ id: string; name: string; code: string; image: string | null; priceCents: number | null; quantity: number; active: boolean; sortOrder: number }>;
};

export const CATALOG_PAGE_SIZE = 24;

const productInclude = {
  brand: true,
  category: true,
  inventory: true,
  skus: { orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }
} satisfies Prisma.ProductInclude;

const productCardSelect = {
  id: true,
  slug: true,
  name: true,
  mpn: true,
  subcategory: true,
  priceCents: true,
  compareAtPriceCents: true,
  baseBoxPriceCents: true,
  baseBoxPieces: true,
  promotionEnabled: true,
  promotionPackagePriceCents: true,
  descriptionPt: true,
  suggestedQuantity: true,
  kitRecommendation: true,
  wholesalePackage: true,
  validityNote: true,
  purchaseNote: true,
  image: true,
  volume: true,
  rating: true,
  reviewCount: true,
  stockStatus: true,
  badges: true,
  active: true,
  brand: { select: { slug: true, name: true } },
  category: { select: { slug: true, label: true } },
  inventory: { select: { quantity: true } },
  skus: {
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      code: true,
      image: true,
      priceCents: true,
      quantity: true,
      active: true,
      sortOrder: true
    }
  }
} satisfies Prisma.ProductSelect;

type SelectedCardProduct = Prisma.ProductGetPayload<{ select: typeof productCardSelect }>;
export type CatalogCardProduct = Omit<SelectedCardProduct, "compareAtPriceCents" | "promotionEnabled" | "promotionPackagePriceCents" | "descriptionPt"> & {
  promotionEnabled?: boolean;
  promotionPackagePriceCents?: number | null;
  descriptionPt?: string;
  compareAtPriceCents?: number | null;
  matchedCodes?: string[];
  matchedShade?: string;
};

type ProductQueryOptions = {
  categorySlug?: string;
  subcategory?: string;
  brandName?: string;
  query?: string;
  sort?: string;
  stockFilter?: string;
  activeOnly?: boolean;
};

type ProductListOptions = ProductQueryOptions & {
  take?: number;
  skip?: number;
};

const getCatalogCodeMatches = cache(getStoreMatches);

// Filters can hide a perfectly valid model or name. Reuse the request's
// exact matches before suggesting a different search for an empty page.
export async function emptyCatalogSuggestion(query: string) {
  if (query.length < 4 || query.length > 120 || (await getCatalogCodeMatches(query)).size) return;
  return correctionFor(query);
}

function productWhere(options: ProductQueryOptions = {}, codeMatches?: CatalogCodeMatches): Prisma.ProductWhereInput {
  const { categorySlug, subcategory, brandName, stockFilter = "all", activeOnly = true } = options;
  const query = options.query?.trim().replace(/[\\%_]/g, "\\$&");
  const searchWhere: Prisma.ProductWhereInput[] = [];
  const replacement = query && replacementForBarcode(query);
  if (replacement) searchWhere.push({ slug: replacement });
  if (codeMatches?.size) searchWhere.push({ id: { in: [...codeMatches.keys()] } });
  // A word like "batom" may be both a SKU and a product name. Keep both results.
  const hasStoredModelCode = Boolean(query && codeMatches?.size && catalogCodeTerms(query)?.titlePattern &&
    [...codeMatches.values()].some((match) => match.storedCode));
  if (query && !hasStoredModelCode) {
    searchWhere.push(
      { name: { contains: query, mode: "insensitive" } },
      { subcategory: { contains: query, mode: "insensitive" } },
      { descriptionPt: { contains: query, mode: "insensitive" } },
      { brand: { name: { contains: query, mode: "insensitive" } } }
    );
  }

  return {
    deletedAt: null,
    slug: stockFilter === "ready" || stockFilter === "out"
      ? { notIn: catalogReviewSlugs }
      : activeOnly ? { notIn: retiredProductSlugs } : undefined,
    id: !INVENTORY_MANAGEMENT_ENABLED && stockFilter === "out" ? { in: [] } : undefined,
    active: activeOnly ? true : undefined,
    stockStatus:
      INVENTORY_MANAGEMENT_ENABLED && (stockFilter === "ready" || stockFilter === "out")
        ? { not: SOURCE_CATALOG_CONSULTATION_STATUS }
        : undefined,
    category: categorySlug && categorySlug !== "all" ? { slug: categorySlug } : undefined,
    subcategory,
    brand: brandName && brandName !== "all" ? { name: brandName } : undefined,
    inventory: INVENTORY_MANAGEMENT_ENABLED
      ? stockFilter === "ready"
        ? { quantity: { gt: 0 } }
        : stockFilter === "out"
          ? { quantity: 0 }
          : undefined
      : undefined,
    OR: searchWhere.length ? searchWhere : undefined
  };
}

function productOrderBy(sort = "featured"): Prisma.ProductOrderByWithRelationInput {
  return sort === "price-asc"
    ? { priceCents: "asc" }
    : sort === "price-desc"
      ? { priceCents: "desc" }
      : sort === "name-asc"
        ? { name: "asc" }
        : sort === "name-desc"
          ? { name: "desc" }
          : { featuredRank: "asc" };
}

const catalogPriceCandidateSelect = {
  id: true,
  slug: true,
  priceCents: true,
  baseBoxPriceCents: true,
  baseBoxPieces: true,
  promotionEnabled: true,
  promotionPackagePriceCents: true,
  wholesalePackage: true,
  stockStatus: true,
  descriptionPt: true
} satisfies Prisma.ProductSelect;

function withProductDisplayText(product: CatalogProduct): CatalogProduct {
  return {
    ...product,
    descriptionPt: reviewedPackageDescription(product),
    name: productDisplayName(product.name, product.brand.name),
    subcategory: customerDisplayText(product.subcategory),
    badges: product.badges.map(customerDisplayText),
    category: {
      ...product.category,
      label: customerDisplayText(product.category.label),
      note: customerDisplayText(product.category.note)
    }
  };
}

function withProductCardDisplayText(product: CatalogCardProduct): CatalogCardProduct {
  return {
    ...product,
    image: storefrontPhoto(product, product.image),
    skus: product.skus.map(sku => sku.image ? { ...sku, image: storefrontPhoto(product, sku.image) } : sku),
    name: productDisplayName(product.name, product.brand.name),
    subcategory: customerDisplayText(product.subcategory),
    badges: product.badges.map(customerDisplayText),
    category: {
      ...product.category,
      label: customerDisplayText(product.category.label)
    }
  };
}

function withProductSearchResult(product: CatalogCardProduct, matches: CatalogCodeMatches): CatalogCardProduct {
  return { ...withProductCardDisplayText(product), matchedCodes: matches.get(product.id)?.codes };
}

// Same public fields and display rules as a catalog result. Do not reuse
// the name, price or availability last seen by a particular browser.
export async function getSavedProducts(slugs: string[]) {
  const rows = await prisma.product.findMany({
    select: productCardSelect,
    where: { active: true, deletedAt: null, slug: { in: slugs, notIn: retiredProductSlugs } }
  });
  return rows.map(withProductCardDisplayText);
}

const getCategoriesCached = unstable_cache(async function getCategories() {
  const categories = await trackCacheRefresh(prisma.category.findMany());
  return categories
    .sort((a, b) => {
      const aIndex = BODY_AREA_CATEGORY_ORDER.indexOf(a.slug);
      const bIndex = BODY_AREA_CATEGORY_ORDER.indexOf(b.slug);
      if (aIndex >= 0 && bIndex >= 0) return aIndex - bIndex;
      if (aIndex >= 0) return -1;
      if (bIndex >= 0) return 1;
      return a.label.localeCompare(b.label, "pt-BR");
    })
    .map((category) => ({
      ...category,
      label: customerDisplayText(category.label),
      note: customerDisplayText(category.note)
    }));
}, ["storefront-categories"], {
  revalidate: 3600,
  tags: [STOREFRONT_CATALOG_CACHE_TAG]
});

export const getCategories = cache(getCategoriesCached);

export async function getFeaturedBrands() {
  const brands = await prisma.brand.findMany({
    where: {
      featured: true,
      products: {
        some: productWhere()
      }
    },
    orderBy: { name: "asc" }
  });

  const visibleBrands = brands.filter(isStorefrontBrand);
  if (visibleBrands.length) return visibleBrands;
  return (await getActiveBrandSummaries()).slice(0, 8);
}

export async function getActiveBrandSummaries() {
  const brands = await prisma.brand.findMany({
    where: {
      products: {
        some: productWhere()
      }
    },
    select: {
      slug: true,
      name: true,
      logo: true,
      descriptionPt: true,
      featured: true,
      _count: {
        select: {
          products: {
            where: productWhere()
          }
        }
      }
    },
    orderBy: [{ featured: "desc" }, { name: "asc" }]
  });

  return brands
    .filter(isStorefrontBrand)
    .map((brand) => ({
      slug: brand.slug,
      name: brand.name,
      logo: brand.logo,
      descriptionPt: brand.descriptionPt,
      featured: brand.featured,
      productCount: brand._count.products
    }))
    .sort((a, b) => {
      if (a.featured !== b.featured) return a.featured ? -1 : 1;
      if (a.productCount !== b.productCount) return b.productCount - a.productCount;
      return a.name.localeCompare(b.name, "pt-BR");
    });
}

const getActiveBrandSummaryCached = cachedCatalogRead(async function getActiveBrandSummary(slug: string) {
  const brand = await prisma.brand.findFirst({
    where: {
      slug,
      products: {
        some: productWhere()
      }
    },
    select: {
      slug: true,
      name: true,
      logo: true,
      origin: true,
      descriptionPt: true,
      featured: true,
      _count: {
        select: {
          products: {
            where: productWhere()
          }
        }
      }
    }
  });

  if (!brand || !isStorefrontBrand(brand)) return null;
  return {
    slug: brand.slug,
    name: brand.name,
    logo: brand.logo,
    origin: brand.origin,
    descriptionPt: brand.descriptionPt,
    featured: brand.featured,
    productCount: brand._count.products
  };
}, "active-brand-summary-v2");

export const getActiveBrandSummary = cache(async (slug: string) => {
  if (isMissingBrand(slug)) return null;
  return getActiveBrandSummaryCached(slug);
});

export async function getProducts(options: ProductListOptions = {}) {
  const { sort = "featured", take, skip } = options;
  const codeMatches = await getCatalogCodeMatches(options.query?.trim() || "");
  const products = await prisma.product.findMany({
    where: productWhere(options, codeMatches),
    select: productCardSelect,
    orderBy: productOrderBy(sort),
    take,
    skip
  });

  return products.map((product) => withProductSearchResult(product, codeMatches));
}

export async function getPromotionPage(page = 1, query = "") {
  const variants = promotionVariantSlugs(query);
  const codeMatches: CatalogCodeMatches = variants ? new Map() : await getCatalogCodeMatches(query.trim());
  const candidates = await prisma.product.findMany({
    where: {
      ...productWhere(variants ? {} : { query }, codeMatches),
      slug: { ...(variants ? { in: variants } : {}), notIn: catalogReviewSlugs },
      promotionEnabled: true
    },
    select: productCardSelect,
    orderBy: [{ featuredRank: "asc" }, { id: "asc" }]
  });
  const valid = candidates.filter((product) => productPromotionPricing(product));
  if (codeMatches.size) valid.sort((a, b) => compareCatalogCodeMatches(codeMatches, a.id, b.id));
  const total = valid.length;
  const totalPages = Math.max(1, Math.ceil(total / CATALOG_PAGE_SIZE));
  const safePage = Math.min(Math.max(1, Math.floor(page) || 1), totalPages);
  return {
    products: valid.slice((safePage - 1) * CATALOG_PAGE_SIZE, safePage * CATALOG_PAGE_SIZE)
      .map((product) => {
        const card = withProductSearchResult(product, codeMatches);
        // Keep the verified shade visible when the mobile title is clamped.
        const shade = variants && card.name.match(/\bCor (\d{2})$/);
        return shade && variants?.includes(card.slug) && card.slug.endsWith(`-cor-${shade[1]}`)
          ? { ...card, matchedShade: shade[0] }
          : card;
      }),
    total, totalPages, page: safePage
  };
}

export async function getHomeProducts() {
  const products = await prisma.product.findMany({
    where: {
      ...productWhere({ stockFilter: "ready" }),
      // Original Feishu sample photos use sku-*; supplier boards use separate paths.
      image: { contains: "/sku-" },
      NOT: { image: { contains: "/products/boards/" } }
    },
    select: productCardSelect,
    orderBy: [{ featuredRank: "asc" }, { id: "asc" }],
    take: 8
  });

  return products.map(withProductCardDisplayText);
}

// Only share identical, unfiltered totals within a single server render.
// Metadata and the listing build separate options objects, so key by the slug.
const categoryProductCount = cache(async (categorySlug: string) =>
  prisma.product.count({ where: productWhere({ categorySlug }) })
);

function countProducts(options: ProductQueryOptions, where: Prisma.ProductWhereInput) {
  if (options.activeOnly !== false && !options.query?.trim() && options.subcategory === undefined &&
      (!options.brandName || options.brandName === "all") &&
      (!options.stockFilter || options.stockFilter === "all")) {
    return categoryProductCount(options.categorySlug || "all");
  }
  return prisma.product.count({ where });
}

export async function getProductCount(options: ProductQueryOptions = {}) {
  const codeMatches = await getCatalogCodeMatches(options.query?.trim() || "");
  return countProducts(options, productWhere(options, codeMatches));
}

// An interactive transaction owns one pg connection. Prisma otherwise starts
// these four relation reads together. Keep the same snapshot and batch by page.
async function readPageCards(tx: Prisma.TransactionClient, ids: string[]): Promise<SelectedCardProduct[]> {
  if (!ids.length) return [];
  const { brand, category, inventory, skus, ...fields } = productCardSelect;
  const products = await tx.product.findMany({
    where: { id: { in: ids } },
    select: { ...fields, brandId: true, categoryId: true }
  });
  const brands = await tx.brand.findMany({
    where: { id: { in: [...new Set(products.map(p => p.brandId))] } },
    select: { id: true, ...brand.select }
  });
  const categories = await tx.category.findMany({
    where: { id: { in: [...new Set(products.map(p => p.categoryId))] } },
    select: { id: true, ...category.select }
  });
  const inventories = await tx.inventory.findMany({
    where: { productId: { in: ids } },
    select: { productId: true, ...inventory.select }
  });
  const variants = await tx.productSku.findMany({
    where: { productId: { in: ids } },
    select: { productId: true, ...skus.select },
    orderBy: skus.orderBy
  });
  const brandById = new Map(brands.map(({ id, ...value }) => [id, value]));
  const categoryById = new Map(categories.map(({ id, ...value }) => [id, value]));
  const inventoryByProduct = new Map(inventories.map(({ productId, ...value }) => [productId, value]));
  const skusByProduct = new Map<string, SelectedCardProduct["skus"]>();
  for (const { productId, ...variant } of variants) {
    const group = skusByProduct.get(productId) ?? [];
    group.push(variant);
    skusByProduct.set(productId, group);
  }
  return products.map(({ brandId, categoryId, ...product }) => {
    const brand = brandById.get(brandId);
    const category = categoryById.get(categoryId);
    if (!brand || !category) throw new Error("Missing required catalog relation");
    return {
      ...product,
      brand,
      category,
      inventory: inventoryByProduct.get(product.id) ?? null,
      skus: skusByProduct.get(product.id) ?? []
    };
  });
}

export async function getProductPage(options: ProductQueryOptions & {
  page?: number;
  pageSize?: number;
  priceRange?: CatalogPriceRange;
} = {}) {
  const pageSize = Math.max(1, Math.min(96, Math.floor(options.pageSize || CATALOG_PAGE_SIZE)));
  const requestedPage = Math.max(1, Math.floor(options.page || 1));
  const codeMatches = await getCatalogCodeMatches(options.query?.trim() || "");
  const where = productWhere(options, codeMatches);
  const { priceRange, sort = "featured" } = options;
  const compareRelevance = [...codeMatches.values()].some(match => match.rank < 3)
    ? (a: string, b: string) => compareCatalogCodeMatches(codeMatches, a, b)
    : undefined;
  if ((priceRange && priceRange !== "all") || isCatalogPriceSort(sort) || (sort === "featured" && compareRelevance)) {
    return prisma.$transaction(async (tx) => {
      const candidates = await tx.product.findMany({
        where,
        select: catalogPriceCandidateSelect,
        orderBy: [productOrderBy(sort), { id: "asc" }]
      });
      const filteredIds = catalogPriceOrderedIds(candidates, priceRange || "all", sort, compareRelevance);
      const total = filteredIds.length;
      const totalPages = Math.max(1, Math.ceil(total / pageSize));
      const page = Math.min(requestedPage, totalPages);
      const pageIds = filteredIds.slice((page - 1) * pageSize, page * pageSize);
      const pageProducts = await readPageCards(tx, pageIds);
      const productById = new Map(pageProducts.map((product) => [product.id, product]));
      const products = pageIds.flatMap((id) => {
        const product = productById.get(id);
        return product ? [withProductSearchResult(product, codeMatches)] : [];
      });

      return {
        products,
        total,
        page,
        pageSize,
        totalPages,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1
      };
    }, { isolationLevel: "RepeatableRead" });
  }
  const [total, products] = await Promise.all([
    countProducts(options, where),
    prisma.product.findMany({
      where,
      select: productCardSelect,
      orderBy: [productOrderBy(sort), { id: "asc" }],
      take: pageSize,
      skip: (requestedPage - 1) * pageSize
    })
  ]);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, totalPages);

  return {
    products: products.map((product) => withProductSearchResult(product, codeMatches)),
    total,
    page,
    pageSize,
    totalPages,
    hasNextPage: page < totalPages,
    hasPreviousPage: page > 1
  };
}

export async function getProductAvailabilityCounts(options: Omit<ProductQueryOptions, "stockFilter"> = {}) {
  const codeMatches = await getCatalogCodeMatches(options.query?.trim() || "");
  const [ready, out] = await Promise.all([
    prisma.product.count({ where: productWhere({ ...options, stockFilter: "ready" }, codeMatches) }),
    prisma.product.count({ where: productWhere({ ...options, stockFilter: "out" }, codeMatches) })
  ]);

  return { ready, out };
}

const getSubcategoryOptionsCached = unstable_cache(async function getSubcategoryOptions(categorySlug: string) {
  if (categorySlug === "all") return [];
  const rows = await trackCacheRefresh(prisma.product.groupBy({
    where: productWhere({ categorySlug }),
    by: ["subcategory"]
  }));
  return rows
    .map(({ subcategory }) => ({ value: subcategory, label: customerDisplayText(subcategory) }))
    .filter(({ label }) => label)
    .sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
}, ["storefront-category-subcategories"], {
  revalidate: 3600,
  tags: [STOREFRONT_CATALOG_CACHE_TAG]
});

export const getSubcategoryOptionsForCategory = cache(getSubcategoryOptionsCached);

export async function getBrandOptionsForCategory(categorySlug?: string) {
  const brands = await prisma.brand.findMany({
    where: {
      products: {
        some: productWhere({ categorySlug })
      }
    },
    select: { name: true, slug: true },
    orderBy: { name: "asc" }
  });

  return brands.filter(isStorefrontBrand).map((brand) => brand.name);
}

const getRecommendationPoolCached = cachedCatalogRead(async function getRecommendationPool(categorySlug?: string) {
  const products = await prisma.product.findMany({
    where: {
      ...productWhere({ categorySlug }),
      slug: { notIn: catalogReviewSlugs },
      stockStatus: INVENTORY_MANAGEMENT_ENABLED ? { not: SOURCE_CATALOG_CONSULTATION_STATUS } : undefined,
      OR: INVENTORY_MANAGEMENT_ENABLED
      ? [{ inventory: { quantity: { gt: 0 } } }, { skus: { some: { active: true, quantity: { gt: 0 } } } }]
      : undefined
    },
    select: productCardSelect,
    orderBy: { featuredRank: "asc" },
    take: 64
  });

  return products.map(withProductCardDisplayText);
}, "recommendation-product-pool-v2");

export async function getRecommendationProducts(options: {
  categorySlug?: string;
  excludeSlug?: string;
  take?: number;
} = {}) {
  const take = Math.max(4, Math.min(64, options.take || 24));
  const products = await getRecommendationPoolCached(options.categorySlug);

  return products.filter((product) => product.slug !== options.excludeSlug).slice(0, take);
}

export async function getPromotionCollections() {
  const stockWhere = {
    ...productWhere(),
    slug: { notIn: catalogReviewSlugs },
    stockStatus: INVENTORY_MANAGEMENT_ENABLED ? { not: SOURCE_CATALOG_CONSULTATION_STATUS } : undefined,
    OR: INVENTORY_MANAGEMENT_ENABLED
      ? [{ inventory: { quantity: { gt: 0 } } }, { skus: { some: { active: true, quantity: { gt: 0 } } } }]
      : undefined
  } satisfies Prisma.ProductWhereInput;
  const [readyStockCount, lowPriceProducts, stockReadyProducts, products] = await Promise.all([
    prisma.product.count({ where: stockWhere }),
    prisma.product.findMany({
      where: stockWhere,
      select: productCardSelect,
      orderBy: { priceCents: "asc" },
      take: 4
    }),
    prisma.product.findMany({
      where: stockWhere,
      select: productCardSelect,
      orderBy: [{ featuredRank: "asc" }, { updatedAt: "desc" }],
      take: 4
    }),
    prisma.product.findMany({
      where: stockWhere,
      select: productCardSelect,
      orderBy: { featuredRank: "asc" },
      take: 32
    })
  ]);
  const displayProducts = products.map(withProductCardDisplayText);
  const withStock = (product: CatalogCardProduct) => !INVENTORY_MANAGEMENT_ENABLED || (product.inventory?.quantity || 0) > 0;
  const hotProducts = [...displayProducts]
    .filter(withStock)
    .sort((a, b) => {
      const aBadge = a.badges.some((badge) => /mais vendido|favorito|destaque/i.test(badge)) ? 1 : 0;
      const bBadge = b.badges.some((badge) => /mais vendido|favorito|destaque/i.test(badge)) ? 1 : 0;
      return bBadge - aBadge || b.reviewCount - a.reviewCount || b.rating - a.rating;
    })
    .slice(0, 4);

  return {
    products: displayProducts,
    lowPriceProducts: lowPriceProducts.map(withProductCardDisplayText),
    hotProducts,
    stockReadyProducts: stockReadyProducts.map(withProductCardDisplayText),
    readyStockCount
  };
}

const getProductCached = cachedCatalogRead(async function getProduct(slug: string) {
  const product = await prisma.product.findFirst({
    where: { slug, active: true, deletedAt: null },
    include: productInclude
  });

  return product ? withProductDisplayText(product) : null;
}, "storefront-product-v2");

export const getProduct = cache(getProductCached);

export async function getProductCanonicalSlug(product: CatalogProduct) {
  const targetSlug = productCanonicalAliases[product.slug];
  return targetSlug ? verifiedProductCanonicalSlug(product, await getProduct(targetSlug)) : product.slug;
}

export async function getRelatedProducts(categorySlug: string, currentSlug: string) {
  const products = await prisma.product.findMany({
    where: {
      active: true,
      deletedAt: null,
      category: { slug: categorySlug },
      slug: { not: currentSlug, notIn: retiredProductSlugs }
    },
    select: productCardSelect,
    take: 4,
    orderBy: { featuredRank: "asc" }
  });

  return products.map(withProductCardDisplayText);
}
