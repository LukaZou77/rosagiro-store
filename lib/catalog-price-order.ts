import { matchesCatalogPriceRange, type CatalogPriceRange } from "./catalog-price-range";
import { productCardPricing } from "./product-wholesale";

type PriceCandidate = Parameters<typeof productCardPricing>[0] & { id: string };

export const catalogSortLabels = {
  featured: "Destaque",
  "price-asc": "Unidade · menor",
  "price-desc": "Unidade · maior",
  "box-price-asc": "Embalagem · menor",
  "box-price-desc": "Embalagem · maior",
  "name-asc": "Alfabética (A-Z)",
  "name-desc": "Alfabética (Z-A)"
};

export function isCatalogPriceSort(sort?: string) {
  return sort === "price-asc" || sort === "price-desc" || sort === "box-price-asc" || sort === "box-price-desc";
}

export function catalogPriceOrderedIds(
  candidates: PriceCandidate[],
  range: CatalogPriceRange,
  sort?: string,
  compareRelevance?: (a: string, b: string) => number
) {
  const sortByBox = sort === "box-price-asc" || sort === "box-price-desc";
  const rows = candidates.map((product) => {
    const pricing = productCardPricing(product);
    return {
      id: product.id,
      unitPriceCents: pricing.unitPriceCents,
      priceCents: sortByBox ? (pricing.package?.priceCents ?? null) : pricing.unitPriceCents
    };
  }).filter((row) => range === "all" || (row.unitPriceCents !== null && matchesCatalogPriceRange(row.unitPriceCents, range)));

  if (isCatalogPriceSort(sort)) {
    const direction = sort === "price-asc" || sort === "box-price-asc" ? 1 : -1;
    rows.sort((a, b) => {
      const tie = () => compareRelevance?.(a.id, b.id) || a.id.localeCompare(b.id);
      if (a.priceCents === null) return b.priceCents === null ? tie() : 1;
      if (b.priceCents === null) return -1;
      return direction * (a.priceCents - b.priceCents) || tie();
    });
  } else if ((!sort || sort === "featured") && compareRelevance) {
    rows.sort((a, b) => compareRelevance(a.id, b.id));
  }
  return rows.map((row) => row.id);
}
