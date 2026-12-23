import { test } from "node:test";
import assert from "node:assert/strict";
import type { CartSummary } from "../lib/cart-summary";
import { acceptsAddition, additionTarget, lifetime, readAdditions, type Addition } from "./CartAddition";

const pack: Addition = { slug: "sku", owner: "customer:A", from: 0, pieces: 24, limit: 120,
  price: 13920, started: 100, hadCart: true };
const line = { slug: pack.slug, requestedQuantity: 24, quantity: 24, active: true, available: true,
  packagePieces: 24, packagePriceCents: 13920, packageValid: true, quantityLimit: 120 };
const quote = { lines: [line] } as CartSummary;

test("navigation transfers a single fresh intent per item, restricted to the same buyer", () => {
  const raw = JSON.stringify([pack, pack, { ...pack, slug: "other" }]);
  assert.deepEqual(readAdditions(raw, pack.owner, 101).map(i => i.slug), ["sku", "other"]);
  for (const owner of ["guest", "customer:B"]) assert.deepEqual(readAdditions(raw, owner, 105), []);
  for (const now of [99, pack.started + lifetime]) assert.deepEqual(readAdditions(raw, pack.owner, now), []);
});
test("malformed or invalid saved amounts cannot initiate a cart change", () => {
  for (const raw of [null, "{}", "broken", "[null]"]) assert.deepEqual(readAdditions(raw, pack.owner, 100), []);
  for (const changes of [{ price: -1 }, { from: -24 }, { pieces: 2.5 }, { from: 11 }, { limit: 2 },
    { item: { name: {} } }, { pieces: 0 }, { started: null }, { slug: "" }]) {
    assert.deepEqual(readAdditions(JSON.stringify([{ ...pack, ...changes }]), pack.owner, 102), []);
  }
});
test("old 24 cannot silently become 36 or 72 and a valid next pack respects its limit", () => {
  assert.equal(additionTarget({ ...pack, from: 24, pieces: 36 }), 0);
  assert.equal(additionTarget({ ...pack, from: 24, limit: 47 }), 0);
  assert.equal(additionTarget({ ...pack, from: 24, limit: 48 }), 48);
});
test("only an exact, available and orderable quote is accepted", () => {
  assert.ok(acceptsAddition(pack, quote));
  for (const changes of [{ slug: "other" }, { requestedQuantity: 48 }, { quantity: 12 }, { packagePieces: 12 },
    { packageValid: false }, { active: false }, { available: false }, { catalogConfirmationRequired: true },
    { quantityLimit: 20 }, { packagePriceCents: 0 }]) {
    assert.equal(acceptsAddition(pack, { lines: [{ ...line, ...changes }] } as CartSummary), false);
  }
  assert.equal(acceptsAddition(pack, { ...quote, orderLimitNotice: "limite" }), false);
  assert.equal(acceptsAddition(pack, { ...quote, lines: [] }), false);
});
