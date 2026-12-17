import { cartContentsLabel } from "./store-sales-lot";
import assert from "node:assert/strict";
import fiveLots from "./verified-five-lots.json";
import test from "node:test";
import { hasStoreSalesLot, isStoreSalesLot, salesTermsForDisplay } from "./store-sales-lot";

test("store lots are limited to the reviewed slug, quantity and price", () => {
  const lot = { slug: "batom-soft-matte-barbie-com-chaveiro-porta-batom-fenzza-bar014", packagePieces: 12, packagePriceCents: 33120 };
  assert.equal(isStoreSalesLot(lot), true);
  const terms = "Lote com 12 cartelas: R$ 331,20.";
  const label = "Unidade de venda: cartela. " + terms;
  assert.equal(salesTermsForDisplay(lot.slug, label, 12, 33120), terms);
  assert.equal(salesTermsForDisplay("other", label, 12, 33120), label);
  assert.equal(salesTermsForDisplay(lot.slug, label, 12, 33121), label);
  const product = { slug: lot.slug, baseBoxPieces: 12, baseBoxPriceCents: 33120 };
  assert.equal(hasStoreSalesLot([product]), true);
  assert.equal(hasStoreSalesLot([{ ...product, promotionEnabled: true }]), false);
  assert.equal(hasStoreSalesLot([{ ...product, baseBoxPieces: null }]), false);
  assert.equal(isStoreSalesLot({ ...lot, packagePieces: 24 }), false);
  assert.equal(isStoreSalesLot({ ...lot, packagePriceCents: 33121 }), false);
  assert.equal(isStoreSalesLot({ ...lot, packagePriceCents: null }), false);
  assert.equal(isStoreSalesLot({ ...lot, slug: "other" }), false);
  assert.equal(isStoreSalesLot({ slug: "amor-anjo-kit-de-lip-gloss-popfruit-am-kt011", packagePieces: 6, packagePriceCents: 12000 }), true);
});

test("unit-only offers are exact five-item lots, independent of the old twelve-item minimum", () => {
  for (const [slug, total] of Object.entries(fiveLots)) {
    assert.ok(Number.isSafeInteger(total) && total > 0 && total % 5 === 0);
    const line = { slug, packagePieces: 5, packagePriceCents: total };
    assert.equal(isStoreSalesLot(line), true);
    assert.equal(isStoreSalesLot({ ...line, packagePriceCents: total + 1 }), false);
    assert.equal(isStoreSalesLot({ ...line, packagePieces: 12, packagePriceCents: total / 5 * 12 }), false);
    assert.equal(isStoreSalesLot({ ...line, slug: slug + "-different" }), false);
    const offer = "Lote com 5 unidades.";
    assert.equal(salesTermsForDisplay(slug, "Unidade de venda: unidade. " + offer, 5, total), offer);
    assert.equal(hasStoreSalesLot([{ slug, baseBoxPieces: 5, baseBoxPriceCents: total, promotionEnabled: true }]), false);
  }
});

test("BRB-127-138 counts sale kits only for the current twelve-kit display", () => {
  const slug = "lip-balm-chaveiro-bobbi-rara-brb-127-138";
  assert.equal(cartContentsLabel(slug, 12, 12), "12 kits");
  assert.equal(cartContentsLabel(slug, 24, 12), "24 kits");
  assert.equal(cartContentsLabel(slug, 24, 24), "24 unidades");
  assert.equal(cartContentsLabel(slug + "-other", 12, 12), "12 unidades");
});
