import assert from "node:assert/strict";
import { test } from "node:test";
import { matchesPackageAdjustment, packageAdjustment } from "./cart-package-adjustment";
import type { CartSummaryLine } from "./cart-summary";

const oldLine: CartSummaryLine = {
  slug: "old-cart-item",
  name: "Produto em embalagem fechada",
  brandName: "",
  image: "",
  productCode: "EXAMPLE",
  requestedQuantity: 24,
  quantity: 24,
  stockQuantity: null,
  quantityLimit: 120,
  packagePieces: 36,
  packagePriceCents: 26280,
  packageCount: 0,
  priceCents: 730,
  packageValid: false,
  active: true,
  available: true,
  warning: "Este produto é vendido somente em embalagem fechada com 36 unidades.",
  lineTotalCents: 0
};

const adjusted: CartSummaryLine = {
  ...oldLine,
  requestedQuantity: 36,
  quantity: 36,
  packageCount: 1,
  packageValid: true,
  warning: "",
  lineTotalCents: 26280
};

test("offers a whole package at the exact package price for a legacy cart quantity", () => {
  assert.deepEqual(packageAdjustment(oldLine), { quantity: 36, totalCents: 26280 });
  assert.deepEqual(packageAdjustment({ ...oldLine, requestedQuantity: 37, packagePriceCents: 26281 }), {
    quantity: 72, totalCents: 52562
  });
  assert.equal(packageAdjustment(adjusted), null);
  assert.equal(matchesPackageAdjustment(oldLine, adjusted), true);
});

test("does not offer adjustment for unavailable packages, consultations or ineligible references", () => {
  for (const changes of [
    { catalogConfirmationRequired: true }, { referencePath: "/produto/old-cart-item#referencias" },
    { active: false }, { packagePieces: null }, { packagePriceCents: null }, { quantityLimit: 35 },
    { packagePriceCents: 2_147_483_648 }
  ]) {
    assert.equal(packageAdjustment({ ...oldLine, ...changes }), null);
  }
});

test("requires the current quote to match the confirmed offer and reference", () => {
  for (const changes of [
    { slug: "different-item" }, { productCode: "DIFFERENT" }, { chosenReference: "DIFFERENT" },
    { packagePieces: 12 }, { packagePriceCents: 26281 }, { lineTotalCents: 26281 }, { requestedQuantity: 24 },
    { quantity: 24 }, { available: false }, { packageValid: false }, { catalogConfirmationRequired: true },
    { quantityLimit: 35 }
  ]) {
    assert.equal(matchesPackageAdjustment(oldLine, { ...adjusted, ...changes }), false);
  }
  assert.equal(matchesPackageAdjustment(oldLine, undefined), false);
});

test("rejects an offered decrease if stock recovers before confirmation", () => {
  const oldLimited = { ...oldLine, requestedQuantity: 37, quantity: 37, available: false, quantityLimit: 36 };
  assert.deepEqual(packageAdjustment(oldLimited), { quantity: 36, totalCents: 26280 });
  assert.equal(matchesPackageAdjustment(oldLimited, { ...adjusted, quantityLimit: 36 }), true);
  assert.equal(matchesPackageAdjustment(oldLimited, adjusted), false);
});
