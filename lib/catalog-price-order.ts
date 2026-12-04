import { matchesCatalogPriceRange, type CatalogPriceRange } from "./catalog-price-range";
import { productCardDisplayUnitPriceCents } from "./product-wholesale";

type PriceCandidate = Parameters<typeof productCardDisplayUnitPriceCents>[0] & { id: string };

export function catalogPriceOrderedIds(
  candidates: PriceCandidate[],
  range: CatalogPriceRange,
  sort?: string
) {
  const rows = candidates.map((product) => ({ id: product.id, priceCents: productCardDisplayUnitPriceCents(product) }))
    .filter((row) => range === "all" || (row.priceCents !== null && matchesCatalogPriceRange(row.priceCents, range)));

  if (sort === "price-asc" || sort === "price-desc") {
    const direction = sort === "price-asc" ? 1 : -1;
    rows.sort((a, b) => {
      if (a.priceCents === null) return b.priceCents === null ? a.id.localeCompare(b.id) : 1;
      if (b.priceCents === null) return -1;
      return direction * (a.priceCents - b.priceCents) || a.id.localeCompare(b.id);
    });
  }
  return rows.map((row) => row.id);
}
