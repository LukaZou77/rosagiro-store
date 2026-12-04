import assert from "node:assert/strict";
import test from "node:test";
import {
  productCardDisplayUnitPriceCents,
  productPromotionPricing,
  productWholesaleLineTotalCents,
  productWholesalePackagePriceCents,
  productWholesaleRegularPackagePriceCents
} from "./product-wholesale";

const wholesaleProduct = {
  priceCents: 1038,
  baseBoxPieces: 36,
  baseBoxPriceCents: 36000,
  wholesalePackage: "Embalagem fechada com 36 unidades: R$ 350,00.",
  descriptionPt: "Preço unitário: 10,38; Embalagem para atacado: 373,50c/36pçs."
};

const promotedProduct = {
  ...wholesaleProduct,
  promotionEnabled: true,
  promotionPackagePriceCents: 30001
};

test("uses the current regular package price and keeps exact offer totals for multiple packages", () => {
  assert.equal(productWholesaleRegularPackagePriceCents(promotedProduct), 37350);
  assert.deepEqual(productPromotionPricing(promotedProduct), {
    regularPackagePriceCents: 37350,
    promotionPackagePriceCents: 30001,
    discountPercent: 19
  });
  assert.equal(productWholesalePackagePriceCents(promotedProduct), 30001);
  assert.equal(productCardDisplayUnitPriceCents(promotedProduct), 833);
  assert.equal(productWholesaleLineTotalCents(promotedProduct, 36), 30001);
  assert.equal(productWholesaleLineTotalCents(promotedProduct, 72), 60002);
  assert.equal(productWholesaleLineTotalCents(promotedProduct, 37), 0);
});

test("defaults to regular pricing and restores it when a promotion is paused", () => {
  assert.equal(productPromotionPricing(wholesaleProduct), null);
  assert.equal(productWholesalePackagePriceCents(wholesaleProduct), 37350);

  const pausedProduct = { ...promotedProduct, promotionEnabled: false };
  assert.equal(productPromotionPricing(pausedProduct), null);
  assert.equal(productWholesalePackagePriceCents(pausedProduct), 37350);
  assert.equal(productWholesaleLineTotalCents(pausedProduct, 72), 74700);
});

test("rejects missing, invalid and non-discounted package prices", () => {
  for (const price of [undefined, null, -1, 0, 30000.5, NaN, Infinity, 37350, 37351]) {
    const product = { ...promotedProduct, promotionPackagePriceCents: price };
    assert.equal(productPromotionPricing(product), null, `promotion price: ${price}`);
    assert.equal(productWholesalePackagePriceCents(product), 37350);
  }
});

test("requires a known package and excludes consultation products", () => {
  const unknownPackage = { ...promotedProduct, baseBoxPieces: null, descriptionPt: "", wholesalePackage: null };
  assert.equal(productPromotionPricing(unknownPackage), null);
  assert.equal(productWholesalePackagePriceCents(unknownPackage), null);

  const consultation = { ...promotedProduct, stockStatus: "Sob consulta" };
  assert.equal(productPromotionPricing(consultation), null);
  assert.equal(productWholesalePackagePriceCents(consultation), 36000);
});

test("uses the updated regular price once it falls below the saved promotion", () => {
  const priceReduced = {
    ...promotedProduct,
    priceCents: 800,
    descriptionPt: "Preço unitário: 8,00; Embalagem para atacado: 288,00c/36pçs."
  };

  assert.equal(productPromotionPricing(priceReduced), null);
  assert.equal(productWholesalePackagePriceCents(priceReduced), 28800);
  assert.equal(productCardDisplayUnitPriceCents(priceReduced), 800);
  assert.equal(productWholesaleLineTotalCents(priceReduced, 72), 57600);
});
