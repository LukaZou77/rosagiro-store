import assert from "node:assert/strict";
import { test } from "node:test";
import { assess, combineCart, emptyLibrary, mergeRows, parseLibrary, pickProduct, readyWatches, rearmWatches, remember, validPacks, validSlug, watchCandidate } from "./shopping-library";
import { library, localOnly, update } from "./shopping-library-client";
import { MAX_WHOLESALE_LINE_QUANTITY } from "./wholesale-order";

const row = { id: "product", sku: "ref", name: "Batom", slug: "batom#ref-rr-1002/1", code: "RR-1002/1", packs: 1, price: 1340, pieces: 6 };
const quote = { ...row, limit: 12, reason: "" };

test("retain exact reference keys, including slash inside a fragment, while rejecting non-catalog paths", () => {
  assert.ok(validSlug(row.slug));
  for (const slug of ["", "../account", "/admin", "batom?next=#", "batom#other", "x".repeat(513)]) assert.ok(!validSlug(slug));
  assert.deepEqual(remember([row], row), [row]);
  assert.deepEqual(mergeRows([row], [{ ...row, packs: 3 }]), [{ ...row, packs: 3 }]);
  assert.throws(() => parseLibrary(JSON.stringify({ ...emptyLibrary, favorites: [row, row] })));
  assert.deepEqual(parseLibrary(JSON.stringify({ ...emptyLibrary, watches: [row] })).watches, [row]);
});

test("scope data is isolated and a storage failure cannot falsely activate a watch", () => {
  const saved = new Map<string, string>();
  const storage = { getItem: (key: string) => saved.get(key), setItem: (key: string, value: string) => saved.set(key, value) };
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "window", { value: {}, configurable: true });
  Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true });
  try {
    update("customer:first", { favorites: [row] });
    assert.deepEqual(library("customer:first").favorites, [row]);
    assert.deepEqual(library("customer:second").favorites, []);
    assert.deepEqual(library("guest").favorites, []);
    storage.setItem = () => { throw new Error("Unavailable"); };
    assert.equal(update("guest", { watches: [row] }, true), false);
    assert.ok(localOnly("guest"));
    assert.deepEqual(library("guest").watches, []);
    update("guest", { recent: [row] });
    assert.deepEqual(library("guest").recent, [row]);
  } finally {
    if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
    else Reflect.deleteProperty(globalThis, "window");
    if (originalStorage) Object.defineProperty(globalThis, "localStorage", originalStorage);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});

test("watch requires a live matching identity, a positive price and at least one available package", () => {
  for (const altered of [{ price: 0 }, { id: "new" }, { sku: "other" }, { limit: 5 }, { reason: "Sob consulta." }]) {
    assert.deepEqual(readyWatches([row], [{ ...quote, ...altered }]), []);
  }
  assert.deepEqual(readyWatches([row], [quote]), [row]);
});

test("review watches require the exact unavailable product, including its selected SKU", () => {
  const waiting = { ...quote, reason: "Sem embalagem completa disponível.", limit: 0 };
  const expected = { slug: row.slug, id: row.id, sku: row.sku, name: row.name, code: row.code };
  assert.deepEqual(watchCandidate(row, waiting), expected);
  assert.deepEqual(watchCandidate(row, { ...waiting, reason: "Sob consulta.", price: 0, pieces: 0 }), expected);
  for (const live of [undefined, quote, { ...waiting, requiresReference: true }, { ...waiting, id: "" },
    { ...waiting, sku: null }, { ...waiting, sku: "another" }, { ...waiting, slug: "outra" }]) {
    assert.equal(watchCandidate(row, live), null);
  }
  assert.equal(watchCandidate({ ...row, sku: null }, { ...waiting, sku: null }), null);
  assert.equal(readyWatches([row], [{ ...quote, requiresReference: true }]).length, 0);
});

test("a dismissal persists without removing availability and rearms only after a matching stock change", () => {
  const dismissed = { ...row, dismissed: true };
  const other = { ...row, slug: "outra", sku: null, dismissed: true };
  const watches = parseLibrary(JSON.stringify({ ...emptyLibrary, watches: [dismissed, other] })).watches;
  assert.deepEqual(readyWatches(watches, [quote]), [dismissed]);
  const waiting = { ...quote, reason: "Sob consulta.", price: 0, pieces: 0 };
  for (const quotes of [[], [quote], [{ ...waiting, id: "replaced" }], [{ ...waiting, sku: "another" }]]) {
    assert.equal(rearmWatches(watches, quotes), watches);
  }
  const next = rearmWatches(watches, [waiting]);
  assert.equal(next[0].dismissed, undefined);
  assert.equal(next[1], watches[1]);
  assert.equal(rearmWatches(next, [waiting]), next);
  assert.deepEqual(readyWatches(next, [quote]), [next[0]]);
});

test("review detects packaging, cents, reference, and available limit after quantities already in cart", () => {
  const check = assess(row, quote, 6, "1");
  assert.equal(check.changed, false);
  assert.equal(check.cents, 1340);
  assert.equal(check.limit, 1);
  assert.ok(assess(row, quote, 6, "2").error);
  assert.ok(assess(row, quote, 12, "1").reason);
  assert.ok(assess(row, quote, 5, "1").reason);
  assert.ok(assess(row, { ...quote, price: 1341 }, 0, "1").changed);
  assert.ok(assess(row, { ...quote, pieces: 8 }, 0, "1").changed);
  assert.ok(assess(row, { ...quote, id: "other" }, 0, "1").reason);
  assert.ok(assess(row, { ...quote, sku: null }, 0, "1").reason);
  assert.ok(assess(row, undefined, 0, "1").reason);
});

test("cart aggregation preserves existing unrelated lines and never truncates invalid quantities", () => {
  for (const value of ["", "2.5", "2e1", " 2", "-4", "0", String(MAX_WHOLESALE_LINE_QUANTITY)]) assert.ok(!validPacks(value, 6));
  assert.ok(validPacks("1000", 6));
  const line = { slug: row.slug, quantity: 6 };
  const other = { slug: "outro", quantity: 2 };
  assert.deepEqual(combineCart([line, other], [line]), [{ ...line, quantity: 12 }, other]);
  assert.throws(() => combineCart([line], [{ ...line, quantity: MAX_WHOLESALE_LINE_QUANTITY }]));
});

test("list picker keeps only the verified reference snapshot and rejects unavailable or changed offers", () => {
  const live = { ...quote, photo: "/catalog/verified.jpg", brand: "Marca" };
  assert.deepEqual(pickProduct(quote, live), row);
  assert.equal(pickProduct(quote), null);
  for (const change of [
    { id: "different" }, { slug: "outra-cor" }, { sku: null }, { price: 1341 }, { pieces: 3 },
    { limit: 5 }, { reason: "Sob consulta." }, { requiresReference: true }
  ]) assert.equal(pickProduct(quote, { ...live, ...change }), null);
  for (const change of [{ id: "" }, { price: 0 }, { pieces: 0 }, { slug: "../admin" }]) {
    const invalid = { ...quote, ...change };
    assert.equal(pickProduct(invalid, invalid), null);
  }
});
