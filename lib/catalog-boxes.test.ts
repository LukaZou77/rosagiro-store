import assert from "node:assert/strict";
import test from "node:test";
import { boxParent, referenceBoxes, resolveBox } from "./catalog-boxes";

const product = {
  id: "rgdrive_678c6dce81819132ddb0ea79", slug: "lapis-para-olhos-com-apontador-popflash-la3001",
  name: "Lápis", image: "parent", active: true, priceCents: 120, baseBoxPriceCents: null, baseBoxPieces: 12,
  stockStatus: "Sob consulta",
  skus: [
    { id: "rgsku_9476a36cc30e0396b4f8469c", code: "LA3001-A", name: "Preto", active: true, priceCents: 120,
      image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1vNlt-8WGowHDB-H-cOmTO09HG2e997jz/258f6a38bb693f5c2135607ca5cef9e69e356375801b50e831cf7955356dd8ef.jpg" },
    { id: "rgsku_533eda482e871e4cf08ebfd3", code: "LA3001-B", name: "Marrom", active: true, priceCents: 120,
      image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1dYRnacB6M2ED5s9q27QgkDfQylJIk3de/7d28889e88fb6a163fa06d9df58f4a3d1d2aa089669329724984150a9cd96edb.jpg" }
  ]
};
const key = product.slug + "#ref-la3001-a";

test("an exact reference uses the verified image, SKU and sealed-box total", () => {
  assert.equal(boxParent(key), product.slug);
  const line = resolveBox(key, product);
  assert.equal(line?.sku?.code, "LA3001-A");
  assert.equal(line?.product.image, product.skus[0].image);
  assert.equal(line?.product.baseBoxPriceCents, 1440);
  assert.equal(line?.product.baseBoxPieces, 12);
  assert.equal(product.baseBoxPriceCents, null);
});

test("the confirmed brown variant has its own SKU and 12-piece display without affecting black", () => {
  const brown = product.slug + "#ref-la3001-b";
  assert.equal(referenceBoxes(product)?.available.length, 2);
  const line = resolveBox(brown, product);
  assert.equal(line?.sku?.id, product.skus[1].id);
  assert.equal(line?.product.baseBoxPriceCents, 1440);
  assert.equal(line?.product.baseBoxPieces, 12);
  assert.equal(line?.product.image, "/catalog/confirmed/la3001-b.svg");
  const drift = { ...product, skus: [product.skus[0], { ...product.skus[1], image: "different" }] };
  assert.equal(resolveBox(brown, drift), null);
  assert.equal(resolveBox(key, drift)?.sku?.code, "LA3001-A");
});

test("unknown keys cannot inherit another SKU's price", () => {
  assert.equal(resolveBox(key + "-unknown", product), null);
  assert.equal(resolveBox(key, { ...product, slug: "other" }), null);
});

test("changes to supplier evidence or promotion status invalidate a previously quoted box", () => {
  for (const change of [{ promotionEnabled: true }, { promotionPackagePriceCents: 800 },
    { compareAtPriceCents: 1500 }, { active: false }, { priceCents: 140 }, { baseBoxPieces: 24 },
    { baseBoxPriceCents: 14400 }, { skus: [] }]) {
    assert.equal(resolveBox(key, { ...product, ...change }), null);
  }
  for (const change of [{ active: false }, { image: "different" }, { priceCents: 125 }, { id: "other" }]) {
    assert.equal(resolveBox(key, { ...product, skus: [{ ...product.skus[0], ...change }] }), null);
  }
});
