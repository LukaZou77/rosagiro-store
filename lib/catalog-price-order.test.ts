import assert from "node:assert/strict";
import test from "node:test";
import { catalogPriceOrderedIds } from "./catalog-price-order";

test("orders by effective package-derived unit price, including active promotions", () => {
  const products = [
    { id: "regular", priceCents: 900, baseBoxPieces: 2, baseBoxPriceCents: 1800 },
    { id: "discount", priceCents: 1200, baseBoxPieces: 2, baseBoxPriceCents: 2400, promotionEnabled: true, promotionPackagePriceCents: 1000 },
    { id: "paused", priceCents: 700, baseBoxPieces: 2, baseBoxPriceCents: 1400, promotionEnabled: false, promotionPackagePriceCents: 200 },
    { id: "unknown", priceCents: 500, stockStatus: "Sob consulta", wholesalePackage: "Unidade de venda: kit." }
  ];
  assert.deepEqual(catalogPriceOrderedIds(products, "all", "price-asc"), ["discount", "paused", "regular", "unknown"]);
  assert.deepEqual(catalogPriceOrderedIds(products, "all", "price-desc"), ["regular", "paused", "discount", "unknown"]);
  assert.deepEqual(catalogPriceOrderedIds(products, "5-10", "price-asc"), ["discount", "paused", "regular"]);
});
