import assert from "node:assert/strict";
import { test } from "node:test";
import { clearMerge, holdMerge, matchesMergeOwner, pendingMergeSnapshot, pendingRows } from "./pending-cart-merge";
import type { Saved } from "./shopping-library";

const scope = "customer:first";
const cart = JSON.stringify([{ slug: "batom#ref-rr-1002/1", quantity: 6 }]);
const row: Saved = {
  slug: "batom#ref-rr-1002/1", name: "Batom", code: "RR-1002/1",
  id: "product", sku: "reference", packs: 2, pieces: 6, price: 1340
};

test("resume requires the identified customer and the reviewed cart", () => {
  const raw = JSON.stringify({ scope, restoreCart: cart, rows: [row] });
  assert.deepEqual(pendingRows(raw, scope, cart), [row]);
  assert.equal(pendingRows(raw, "customer:second", cart), null);
  assert.equal(pendingRows(raw, "guest", cart), null);
  assert.equal(pendingRows(raw, scope, "[]"), null);
  const editedCart = JSON.stringify([{ slug: row.slug, quantity: 12 }]);
  assert.equal(pendingRows(raw, scope, editedCart), null);
});

test("resume rejects corrupt records and unsafe selections", () => {
  assert.equal(pendingRows("{", scope, cart), null);
  for (const rows of [
    [],
    [row, { ...row, packs: 1 }],
    [{ ...row, slug: "../batom" }],
    [{ ...row, id: "" }],
    [{ ...row, packs: 0 }],
    [{ ...row, pieces: 1.5 }],
    [{ ...row, price: -1 }]
  ]) {
    const raw = JSON.stringify({ scope, restoreCart: cart, rows });
    assert.equal(pendingRows(raw, scope, cart), null, raw);
  }
});

test("only the matching snapshot can clear a pending merge", () => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { value: new EventTarget(), configurable: true });
  try {
    const first = holdMerge(scope, cart, [row]);
    assert.equal(matchesMergeOwner(scope, "guest"), false);
    assert.equal(pendingMergeSnapshot(), first);
    const updatedRow = { ...row, packs: 1 };
    const second = holdMerge(scope, cart, [updatedRow]);
    clearMerge(first);
    assert.equal(pendingMergeSnapshot(), second);
    assert.deepEqual(pendingRows(second, scope, cart), [updatedRow]);
    clearMerge(second);
    assert.equal(pendingMergeSnapshot(), null);
    const selected = { ...row, input: "3", excluded: true };
    const memoryOnly = holdMerge(scope, cart, [selected], false);
    assert.equal(matchesMergeOwner(scope, "guest"), true);
    assert.equal(matchesMergeOwner(scope, "customer:second"), false);
    assert.deepEqual(pendingRows(memoryOnly, scope, cart), [selected]);
    clearMerge(memoryOnly);
    assert.equal(matchesMergeOwner(scope, "guest"), false);
  } finally {
    clearMerge();
    if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
    else Reflect.deleteProperty(globalThis, "window");
  }
});
