import test from "node:test";
import assert from "node:assert/strict";
import type { CartSummary, CartSummaryLine } from "@/lib/cart-summary";
import { applyEdits, edit, inquiryText, matchesQuote, previewCart, validPackInput } from "./CartEditing";
import { completionPlans } from "@/lib/cart-completion-plans";
import { MAX_WHOLESALE_LINE_QUANTITY } from "@/lib/wholesale-order";

const basket = {
  cart: [{ slug: "a", quantity: 12 }, { slug: "b", quantity: 4 }, { slug: "c", quantity: 1 }],
  later: [{ slug: "a", quantity: 6 }]
};
const line: CartSummaryLine = {
  slug: "a", name: "Produto A", productCode: "TEST-A", brandName: "", image: "", priceCents: 3830,
  packageValid: true, packagePieces: 6, packageCount: 2, packagePriceCents: 22980, active: true, available: true,
  quantityLimit: 30, stockQuantity: null, requestedQuantity: 12, quantity: 12, warning: "", lineTotalCents: 45960
};
function candidate(slug: string, packagePriceCents: number, quantityLimit = 5) {
  return { slug, packagePriceCents, packagePieces: 5, quantityLimit, name: slug, brandName: "", priceCents: 0, image: "", reason: "" };
}
const quote: CartSummary = {
  lines: [line], subtotalCents: 45960, totalCents: 45960, discountCents: 0, minimumOrderCents: 50000,
  remainingToMinimumCents: 4040, minimumReached: false, packageReady: true, recommendations: [candidate("b", 4250)]
};

test("whole packages only, including limits greater than a demo cap", () => {
  for (const invalid of ["", " ", "0", "-2", "4.5", "3,6", "1e2", "1002", "1 2"]) {
    assert.equal(validPackInput(invalid, 1001), false);
  }
  assert.ok(validPackInput("1001", 1001));
});

test("batch move and undo change only affected SKUs, reject stale undo atomically", () => {
  const changes = basket.cart.slice(0, 2).map(row => edit(basket, { slug: row.slug, cart: -row.quantity, later: row.quantity }));
  const next = applyEdits(basket, changes)!;
  assert.deepEqual(next, { cart: [{ slug: "c", quantity: 1 }], later: [{ slug: "a", quantity: 18 }, { slug: "b", quantity: 4 }] });
  next.cart[0].quantity = 5;
  const undo = applyEdits(next, changes, true)!;
  assert.equal(undo.cart.find(row => row.slug === "c")?.quantity, 5);
  assert.deepEqual(undo.later, basket.later);
  next.later[1].quantity = 8;
  assert.equal(applyEdits(next, changes, true), null);
  assert.equal(next.later[0].quantity, 18);
});

test("restoring held items merges quantities once, without truncating overflows", () => {
  const changes = [edit(basket, { slug: "a", cart: 6, later: -6 })];
  const next = applyEdits(basket, changes)!;
  assert.equal(next.cart[0].quantity, 18);
  assert.deepEqual(next.later, []);
  assert.equal(applyEdits(next, changes), null);
  assert.deepEqual(applyEdits(next, changes, true), basket);
  assert.equal(applyEdits(basket, [edit(basket, { slug: "a", cart: MAX_WHOLESALE_LINE_QUANTITY, later: 0 })]), null);
});

test("preview is exact, never checkout-ready, keeps untouched row identities", () => {
  const extra = { ...line, slug: "b" };
  const preview = previewCart({ ...quote, lines: [line, extra] }, [{ slug: "a", quantity: 18 }, { slug: "b", quantity: 12 }])!;
  assert.equal(preview.lines[1], extra);
  assert.equal(preview.totalCents, 5 * 22980);
  assert.equal(preview.packageReady, false);
  assert.equal(previewCart(quote, [{ slug: "a", quantity: 13 }]), null);
  assert.equal(previewCart(quote, [{ slug: "a", quantity: 36 }]), null);
});

test("revalidation rejects stale packaging, price, quantity and availability", () => {
  const items = [{ slug: "a", quantity: 12 }];
  assert.ok(matchesQuote(items, quote, [line]));
  for (const change of [{ available: false }, { packagePriceCents: 22981 }, { packagePieces: 12 }, { quantity: 6 }]) {
    assert.equal(matchesQuote(items, { ...quote, lines: [{ ...line, ...change }] }, [line]), false);
  }
});

test("gap, package totals and unit counts use exact cents", () => {
  assert.equal(quote.minimumOrderCents - quote.subtotalCents, 4040);
  const [best] = completionPlans(quote);
  assert.equal(best.amount, 4250);
  assert.equal(best.amount + quote.subtotalCents, 50210);
  assert.equal(best.packs + line.packageCount, 3);
  assert.equal(best.items[0].packagePieces * best.items[0].packs + line.quantity, 17);
});

test("offers are sufficient, unique, within stock and pack limits, ordered by overage", () => {
  const recommendations = [candidate("b", 2020, 5), candidate("c", 2020), candidate("d", 4045),
    candidate("e", 4045), candidate("f", 4090), candidate("g", 4040, 4)];
  const plans = completionPlans({ ...quote, recommendations });
  assert.deepEqual(plans.map(plan => plan.amount), [4040, 4045, 4090]);
  assert.deepEqual(plans[0].items.map(item => item.slug), ["b", "c"]);
  for (const plan of plans) {
    assert.ok(plan.items.length <= 2 && plan.packs <= 4);
    assert.ok(plan.items.every(item => item.current + item.packs * item.packagePieces <= item.quantityLimit));
  }
  assert.deepEqual(completionPlans({ ...quote, packageReady: false }), []);
  assert.deepEqual(completionPlans({ ...quote, minimumOrderCents: quote.subtotalCents }), []);
  assert.deepEqual(completionPlans({ ...quote, lines: [{ ...line, quantityLimit: 12 }], recommendations: [candidate("b", 1000, 30)] }), []);
});

test("inquiry includes references, pack totals and freight, excludes held products from subtotal", () => {
  const draft = inquiryText([line, { ...line, available: false, chosenReference: "VAR-32" }]).replaceAll("\u00a0", " ");
  if (process.env.NEXT_PUBLIC_RG_FREIGHT_COPY === "combined-release") {
    assert.match(draft, /o frete e o prazo para minha cidade/);
    assert.doesNotMatch(draft, /à parte|separadamente/);
  } else assert.match(draft, /frete é pago à parte/);
  for (const fragment of ["TEST-A", "2 emb.", "12 unidades", "R$ 459,60", "VAR-32", "fora do subtotal"]) {
    assert.ok(draft.includes(fragment));
  }
  assert.ok(!draft.includes("919,20"));
});
