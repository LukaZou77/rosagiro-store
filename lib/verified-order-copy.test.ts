import test from "node:test";
import assert from "node:assert/strict";
import type { CatalogProduct } from "./catalog";
import { verifiedOrderCopy } from "./verified-order-copy";
import data from "./verified-order-copy.json";
import details from "./verified-detail-copy.json";
import saleUnits from "./verified-sale-lots.json";
import { isStoreSalesLot, salesTermsForDisplay } from "./store-sales-lot";

test("reviewed descriptions match the full product, sales terms and active variants", () => {
  for (const [slug, v] of Object.entries(details)) {
    const product = {
      slug, name: v.name, image: v.image, mpn: v.mpn, gallery: v.gallery, active: true,
      priceCents: v.unit, stockStatus: "stock" in v ? v.stock : "Em estoque", descriptionPt: v.raw, wholesalePackage: v.terms,
      baseBoxPieces: v.qty, baseBoxPriceCents: v.total,
      skus: v.variants.map(code => ({ code, active: true })).reverse()
    } as CatalogProduct;
    assert.equal(verifiedOrderCopy(product, v.before, true), v.pt);
    assert.equal(verifiedOrderCopy(product, v.before, false), v.before);
    assert.equal(verifiedOrderCopy(product, "manual", true), "manual");
    assert.ok(!v.pt.includes("Disponibilidade sob consulta"));
    for (const diff of [{ promotionEnabled: true }, { compareAtPriceCents: v.total + 1 }, { promotionPackagePriceCents: 1 },
      { name: "other" }, { active: false }, { mpn: "other" }, { slug: slug + "-alternate" }, { image: "new" },
      { gallery: ["new"] }, { descriptionPt: "edit" }, { stockStatus: "stock" in v ? "Em estoque" : "Sob consulta" }, { wholesalePackage: "other" },
      { priceCents: v.unit + 1 }, { baseBoxPieces: v.qty + 1 }, { baseBoxPriceCents: v.total + 1 },
      { skus: [{ code: "added", active: true }] }]) {
      assert.equal(verifiedOrderCopy({ ...product, ...diff } as CatalogProduct, v.before, true), v.before);
    }
  }
});

test("only verified sales groups replace manufacturer-pack claims, preserving amount and quantity", () => {
  const all = new Map(Object.entries(details));
  for (const [slug, [pieces, total]] of Object.entries(saleUnits)) {
    const row = all.get(slug)!;
    assert.deepEqual([row.qty, row.total], [pieces, total]);
    assert.equal(isStoreSalesLot({ slug, packagePieces: pieces, packagePriceCents: total }), true);
    assert.equal(salesTermsForDisplay(slug, row.terms, pieces, total), "Lote com " + row.terms.split(" com ")[1]);
    assert.equal(salesTermsForDisplay(slug, row.terms, pieces, total + 1), row.terms);
    assert.equal(salesTermsForDisplay(slug, row.terms, pieces + 1, total), row.terms);
    assert.equal(salesTermsForDisplay(slug + "-other", row.terms, pieces, total), row.terms);
  }
});

test("supplier notice corrections are restricted to the reviewed orderable packages", () => {
  for (const [slug, v] of Object.entries(data)) {
    const p = { slug, active: true, name: v.name, brand: { name: "" }, image: v.image, mpn: v.mpn,
      stockStatus: v.stock, baseBoxPriceCents: v.total, baseBoxPieces: v.qty, descriptionPt: v.before,
      skus: [] } as unknown as CatalogProduct;
    assert.equal(verifiedOrderCopy(p, v.before, true), v.pt);
    assert.ok(v.before.endsWith(" Disponibilidade sob consulta."));
    assert.ok(!v.pt.includes("sob consulta"));
    assert.equal(verifiedOrderCopy(p, v.before, false), v.before);
    for (const edit of [{ slug: slug+"-v2" }, { mpn: "new" }, { name: "new" }, { image: "changed" },
      { active: false }, { promotionEnabled: true }, { stockStatus: "changed" }, { baseBoxPriceCents: v.total+1 },
      { baseBoxPieces: v.qty+1 }, { descriptionPt: "new" }, { skus: [{code:"NEW", active:true}] }]) {
      assert.equal(verifiedOrderCopy({ ...p, ...edit } as CatalogProduct, v.before, true), v.before);
    }
    assert.equal(verifiedOrderCopy(p, "new", true), "new");
  }
});

test("only the reviewed LR91135 inquiry copy drops the obsolete image-price sentence", () => {
  const text = "Cosmetic Set Love Rain. Referência LR91135. Imagem integral do fornecedor com preço e apresentação comercial. Confirme disponibilidade e composição antes de fechar o pedido.";
  const product = { slug: "cosmetic-set-love-rain-lr91135", stockStatus: "Sob consulta", descriptionPt: text } as CatalogProduct;
  assert.equal(verifiedOrderCopy(product, text, false), "Cosmetic Set Love Rain. Referência LR91135. Confirme disponibilidade e composição antes de fechar o pedido.");
  assert.equal(verifiedOrderCopy({ ...product, stockStatus: "Em estoque" }, text, false), text);
  assert.equal(verifiedOrderCopy({ ...product, promotionEnabled: true }, text, false), text);
  assert.equal(verifiedOrderCopy(product, text + " Novo.", false), text + " Novo.");
});
