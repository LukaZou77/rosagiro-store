import assert from "node:assert/strict";
import test from "node:test";
import { adminPromotionListHref, parsePromotionPackagePrice, validateAdminPromotion } from "./admin-promotion";

const product = {
  active: true,
  deletedAt: null,
  stockStatus: "Em estoque",
  priceCents: 1050,
  baseBoxPieces: 36,
  baseBoxPriceCents: 37800,
  descriptionPt: "Preço unitário: 10,50; Embalagem para atacado: 360,00c/36pçs.",
  promotionPackagePriceCents: 31000
};

test("parses currency exactly and caps the stored integer", () => {
  assert.equal(parsePromotionPackagePrice(" 300,01 "), 30001);
  assert.equal(parsePromotionPackagePrice("95.90"), 9590);
  assert.equal(parsePromotionPackagePrice("95,9"), 9590);
  assert.equal(parsePromotionPackagePrice("100"), 10000);
  assert.equal(parsePromotionPackagePrice("1.234,56"), 123456);
  assert.equal(parsePromotionPackagePrice("21.474.836,47"), 2147483647);
  assert.equal(parsePromotionPackagePrice("21.474.836,48"), null);
});

test("rejects malformed or nonpositive promotional prices without stripping junk", () => {
  for (const value of [null, 90, "", "0", "-95,90", "+95", "R$ 95", "95,90abc", "1e2", "1.000", "2,123", "1 000", "1,000.50", "95,"]) {
    assert.equal(parsePromotionPackagePrice(value), null, `price: ${value}`);
  }
});

test("validates against the current regular package price, including legacy precedence", () => {
  assert.deepEqual(validateAdminPromotion(product, true, "350,01"), {
    data: { promotionEnabled: true, promotionPackagePriceCents: 35001 }
  });
  assert.deepEqual(validateAdminPromotion(product, true, "360,00"), { error: "notDiscounted" });
  assert.deepEqual(validateAdminPromotion(product, true, "370,00"), { error: "notDiscounted" });
  assert.deepEqual(validateAdminPromotion(product, true, "0"), { error: "invalidPrice" });
});

test("blocks ineligible products from joining and allows a saved offer to be paused intact", () => {
  assert.deepEqual(validateAdminPromotion({ ...product, active: false }, true, "90"), { error: "hidden" });
  assert.deepEqual(validateAdminPromotion({ ...product, stockStatus: "Sob consulta" }, true, "90"), { error: "consultation" });
  assert.deepEqual(validateAdminPromotion({ ...product, baseBoxPieces: null, descriptionPt: "" }, true, "90"), { error: "package" });
  assert.deepEqual(validateAdminPromotion({ ...product, active: false }, false, "100"), {
    data: { promotionEnabled: false, promotionPackagePriceCents: 31000 }
  });
});

test("preserves selected filter and search on pagination and pause redirect", () => {
  assert.equal(adminPromotionListHref({ query: "batom & gloss", selected: true, page: 2 }, true),
    "/admin/ofertas?q=batom+%26+gloss&filter=selected&page=2&saved=paused");
  assert.equal(adminPromotionListHref({ query: "", selected: false, page: 1 }), "/admin/ofertas");
});
