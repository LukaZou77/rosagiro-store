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

test("orders by displayed package totals while a selected range continues to use unit prices", () => {
  const products = [
    { id: "many-pieces", priceCents: 600, baseBoxPieces: 10, baseBoxPriceCents: 6000 },
    { id: "small-box", priceCents: 900, baseBoxPieces: 2, baseBoxPriceCents: 1800 },
    { id: "promotion", priceCents: 1600, baseBoxPieces: 2, baseBoxPriceCents: 3200, promotionEnabled: true, promotionPackagePriceCents: 1400 },
    { id: "unknown", priceCents: 500, stockStatus: "Sob consulta", wholesalePackage: "Unidade de venda: unidade." }
  ];
  assert.deepEqual(catalogPriceOrderedIds(products, "all", "box-price-asc"), ["promotion", "small-box", "many-pieces", "unknown"]);
  assert.deepEqual(catalogPriceOrderedIds(products, "all", "box-price-desc"), ["many-pieces", "small-box", "promotion", "unknown"]);
  assert.deepEqual(catalogPriceOrderedIds(products, "5-10", "box-price-asc"), ["promotion", "small-box", "many-pieces", "unknown"]);
});

test("uses code relevance in featured order and as a tie breaker for explicit price order", () => {
  const products = [
    { id: "regular", priceCents: 500 },
    { id: "normalized", priceCents: 600 },
    { id: "exact", priceCents: 600 }
  ];
  const ranks = new Map([["exact", 0], ["normalized", 1]]);
  const compare = (a: string, b: string) => (ranks.get(a) ?? 2) - (ranks.get(b) ?? 2);
  assert.deepEqual(catalogPriceOrderedIds(products, "all", "featured", compare), ["exact", "normalized", "regular"]);
  assert.deepEqual(catalogPriceOrderedIds(products, "all", "price-asc", compare), ["regular", "exact", "normalized"]);
});
