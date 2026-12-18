import assert from "node:assert/strict";
import test from "node:test";
import type { CatalogProduct } from "./catalog";
import items from "./reviewed-catalog-skus.json";
import { reviewedMerchantSku } from "./reviewed-search-metadata";

test("catalog identifiers belong only to the exact sellable unit and its active variants", () => {
  const seen = new Set<string>();
  for (const [slug, item] of Object.entries(items)) {
    const key = item.sku.toUpperCase().replace(/[^A-Z0-9]/g, "");
    assert.match(item.sku, /^[A-Za-z0-9./-]{1,50}$/);
    assert.ok(!seen.has(key));
    seen.add(key);
    const skus = [...item.codes].reverse().map(code => ({ active: true, code }));
    const product = {
      slug, active: true, name: item.name, brand: { slug: item.brand }, image: item.image,
      priceCents: item.unit, baseBoxPieces: item.qty, baseBoxPriceCents: item.total,
      stockStatus: item.status, skus
    };
    const get = (diff: object, qty = item.qty, price = item.total) =>
      reviewedMerchantSku({ ...product, ...diff } as unknown as CatalogProduct, qty, price);
    assert.equal(get({}), item.sku);
    assert.equal(get({}, item.qty + 1), undefined);
    assert.equal(get({}, item.qty, item.total + 1), undefined);
    for (const diff of [
      { slug: slug + "-other" }, { active: false }, { image: "other" }, { brand: { slug: "other" } },
      { name: "other" }, { promotionEnabled: true }, { priceCents: item.unit + 1 }, { stockStatus: "changed" },
      { baseBoxPriceCents: 0 }, { baseBoxPieces: 0 }, { gtin: "123" }, { mpn: "NEW" },
      { skus: [...skus, { code: "X", active: true }] }
    ]) assert.equal(get(diff), undefined);
    if (skus.length) {
      assert.equal(get({ skus: skus.slice(1) }), undefined);
      assert.equal(get({ skus: [{ active: true, code: "other" }, ...skus.slice(1)] }), undefined);
    }
    if (skus.length > 1) assert.ok(!skus.some(s => s.code === item.sku));
  }
});
