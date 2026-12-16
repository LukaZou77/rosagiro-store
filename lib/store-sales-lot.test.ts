import assert from "node:assert/strict";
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
