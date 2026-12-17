import assert from "node:assert/strict";
import test from "node:test";
import type { CatalogProduct } from "./catalog";
import data from "./reviewed-search-data.json";
import packs from "./reviewed-pack-copy.json";
import { verifiedOrderCopy } from "./verified-order-copy";
import { reviewedMerchantSku, reviewedSearchMetadata } from "./reviewed-search-metadata";

test("photo-confirmed sales units preserve original text and codes on changes", () => {
  for (const [slug, item] of Object.entries(packs)) {
    const priceCents = item.total / item.qty;
    const sku = { code: item.code, name: item.code, image: item.image, active: true, priceCents };
    const p = { slug, name: item.name, image: item.image, gallery: [item.gallery], priceCents, stockStatus: "Em estoque",
      active: true, baseBoxPriceCents: item.total, baseBoxPieces: item.qty, descriptionPt: item.before, skus: [sku] } as CatalogProduct;
    assert.equal(verifiedOrderCopy(p, "original", true), item.pt);
    assert.equal(verifiedOrderCopy(p, "original", false), "original");
    assert.equal(reviewedMerchantSku(p, item.qty, item.total), item.code);
    for (const diff of [{ descriptionPt: "edited" }, { gallery: [] }, { image: "new" }, { promotionEnabled: true },
      { baseBoxPieces: 24 }, { skus: [] }, { priceCents: priceCents + 1 }, { stockStatus: "Sob consulta" }]) {
      assert.equal(verifiedOrderCopy({ ...p, ...diff }, "original", true), "original");
      assert.equal(reviewedMerchantSku({ ...p, ...diff }, item.qty, item.total), undefined);
    }
  }
});

test("only the verified volumes are eligible for the search title", () => {
  for (const [slug, item] of Object.entries(data.titles)) {
    const p = { ...item, slug, active: true, descriptionPt: item.volumeMl + " ml Texto" } as unknown as CatalogProduct;
    const get = (changes: Partial<CatalogProduct>) => reviewedSearchMetadata({ ...p, ...changes }, p.name, "original");
    assert.deepEqual(get({}), { title: item.title, description: "original" });
    for (const change of [{ image: "other" }, { descriptionPt: "99 ml" }, { promotionEnabled: true }, { mpn: "new" }]) {
      assert.equal(get(change).title, p.name);
    }
  }
});

test("consultation summaries retain live terms and never replace a new offer", () => {
  for (const [slug, item] of Object.entries(data.summaries)) {
    const p = { ...item, slug, active: true } as unknown as CatalogProduct;
    for (const source of [" da imagem", ""]) {
      const text = `Preço unitário${source}: R$ 10,10. Embalagem e preço via WhatsApp. Pedido mínimo R$ 600,00.`;
      assert.equal(reviewedSearchMetadata(p, p.name, text).description, item.label + " " + text);
      assert.equal(reviewedSearchMetadata({ ...p, promotionEnabled: true }, p.name, text).description, text);
    }
    assert.equal(reviewedSearchMetadata(p, p.name, "Oferta").description, "Oferta");
  }
});

test("merchant codes require the exact single active SKU, price, package and photo", () => {
  for (const [slug, item] of Object.entries(data.skus)) {
    const priceCents = item.total / item.qty;
    const sku = { code: item.code, name: item.code, active: true, priceCents, image: item.image } as CatalogProduct["skus"][number];
    const p = { slug, name: item.name, image: item.image, priceCents, stockStatus: "Em estoque",
      active: true, skus: [sku] } as CatalogProduct;
    assert.equal(reviewedMerchantSku(p, item.qty, item.total), item.code);
    assert.equal(reviewedMerchantSku(p, item.qty + 1, item.total), undefined);
    assert.equal(reviewedMerchantSku(p, item.qty, item.total + 1), undefined);
    for (const change of [{ slug: "other" }, { skus: [sku, sku] }, { skus: [{ ...sku, active: false }] },
      { skus: [{ ...sku, code: "other" }] }, { skus: [{ ...sku, image: "other" }] }, { stockStatus: "Sob consulta" },
      { mpn: "new" }, { promotionEnabled: true }, { active: false }]) {
      assert.equal(reviewedMerchantSku({ ...p, ...change }, item.qty, item.total), undefined);
    }
  }
});
