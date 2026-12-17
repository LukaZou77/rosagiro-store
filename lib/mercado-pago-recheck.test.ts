import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";

const minute = 60_000;
let now = Date.parse("2026-12-17T12:00:00Z");
function pending(id = 1, age = 10) {
  const orderNumber = `RG-TEST-${id}`;
  return {
    orderNumber, status: "PENDING_PAYMENT", totalCents: 4595, createdAt: new Date(now - age * minute),
    paymentReviewIssues: [] as { id: string }[],
    payment: {
      provider: "MERCADO_PAGO", method: "PIX", status: "PENDING", paidAt: null as Date | null,
      providerPreferenceId: `pref-${id}`, providerPaymentId: null as string | null,
      providerStatus: "preference_created", providerExternalReference: orderNumber, amountCents: 4595,
      providerStatusDetail: null as string | null, syncError: null as string | null
    }
  };
}

type Order = ReturnType<typeof pending>;
type Selection = {
  where: { OR: { createdAt: { gt: Date; lte: Date } }[] };
  take: number;
};

let orders: Order[];
let search: (reference: string) => unknown;
let outcome: string;
const requested: string[] = [];
// Only simulate the date ranges. All safety checks must also hold if the rows
// returned by the selection are stale by the time the worker sees them.
const findMany = mock.fn(async ({ where, take }: Selection) => orders.filter(order =>
  where.OR.some(({ createdAt }) => order.createdAt > createdAt.gt && order.createdAt <= createdAt.lte)
).slice(0, take));
const reconcile = mock.fn(async (...args: unknown[]) => {
  assert.deepEqual(args[3], { approvedOnly: true });
  return outcome;
});
mock.module(new URL("./db.ts", import.meta.url).href, { exports: { prisma: { order: { findMany } } } });
mock.module(new URL("./mercado-pago.ts", import.meta.url).href, { exports: {
  mercadoPagoConfig: () => ({ accessToken: "synthetic-token", mode: "mercado_pago_live", publicUrl: "https://example.test" }),
  reconcileMercadoPagoPaymentForOrder: reconcile
} });
const { runMercadoPagoRecheck } = await import("./mercado-pago-recheck");

function page(...results: unknown[]) {
  return { paging: { total: results.length, limit: 50, offset: 0 }, results };
}
function approved(reference: string) {
  return { id: 1234, external_reference: reference, status: "approved", live_mode: true,
    currency_id: "BRL", transaction_amount: 45.95, captured: true, status_detail: "accredited" };
}

beforeEach(t => {
  assert.ok("mock" in t);
  now = Math.ceil(now / (15 * minute)) * 15 * minute + 24 * 60 * minute;
  t.mock.method(Date, "now", () => now);
  orders = [pending()];
  search = reference => page(approved(reference));
  outcome = "paid";
  requested.length = 0;
  findMany.mock.resetCalls();
  reconcile.mock.resetCalls();
  t.mock.method(globalThis, "fetch", async (url: URL, init: RequestInit) => {
    assert.equal(init.method, "GET");
    assert.equal(url.pathname, "/v1/payments/search");
    const reference = url.searchParams.get("external_reference") ?? "";
    requested.push(reference);
    return Response.json(search(reference));
  });
});

test("missed webhook with a saved preference uses one strict lookup and approved-only reconciliation", async () => {
  const [first, second] = await Promise.all([runMercadoPagoRecheck(), runMercadoPagoRecheck()]);
  assert.deepEqual(first, { candidates: 1, checked: 1, paid: 1, unchanged: 0, review: 0, errors: 0, limited: false });
  assert.deepEqual(second, first);
  assert.deepEqual(requested, [orders[0].orderNumber]);
  assert.deepEqual(reconcile.mock.calls.map(call => call.arguments), [[orders[0].orderNumber, "1234", 4595, { approvedOnly: true }]]);
});

test("a rejected earlier attempt may be superseded by a unique new approval", async () => {
  Object.assign(orders[0].payment, { status: "FAILED", providerStatus: "rejected", providerPaymentId: "1111",
    syncError: "Mercado Pago retornou rejected." });
  search = reference => page({ ...approved(reference), id: 1111, status: "rejected" }, approved(reference));
  assert.equal((await runMercadoPagoRecheck()).paid, 1);
  assert.equal(reconcile.mock.calls[0].arguments[1], "1234");
});

test("settled, canceled, adjusted, inconsistent and ineligible orders never reach the provider", async () => {
  const variants = [
    { status: "PAID" }, { paidAt: new Date() }, { provider: "SIMULATED" }, { method: "SIMULATED" },
    { amountCents: 1 }, { providerExternalReference: "RG-OTHER" }, { providerPreferenceId: null },
    { providerStatus: "refunded" }, { providerStatus: "in_mediation" }, { providerStatus: "charged_back" },
    { providerStatusDetail: "partially_refunded" }, { syncError: "Mercado Pago retornou refunded." }
  ];
  orders = variants.map((fields, i) => {
    const order = pending(i);
    Object.assign(order.payment, fields);
    return order;
  });
  orders.push({ ...pending(), status: "CANCELED" }, { ...pending(), paymentReviewIssues: [{ id: "issue" }] },
    pending(98, 1), pending(99, 1441));
  assert.equal((await runMercadoPagoRecheck()).checked, 0);
  assert.deepEqual(requested, []);
  assert.equal(reconcile.mock.callCount(), 0);
});

test("a pending ID cannot be replaced, and a changed detail never counts as a payment", async () => {
  orders.push(pending(2));
  Object.assign(orders[0].payment, { providerPaymentId: "1111", providerStatus: "pending" });
  Object.assign(orders[1].payment, { providerPaymentId: "1234", providerStatus: "in_process" });
  outcome = "review";
  const result = await runMercadoPagoRecheck();
  assert.equal(result.review, 2);
  assert.equal(result.paid, 0);
  assert.equal(reconcile.mock.callCount(), 1);
  assert.equal(reconcile.mock.calls[0].arguments[0], orders[1].orderNumber);
});

test("no payments, rejection, processing, refund, chargeback, incomplete page and duplicate approvals do not settle", async () => {
  orders = Array.from({ length: 8 }, (_, i) => pending(i));
  search = reference => {
    const row = approved(reference);
    return [page(), page({ ...row, status: "rejected" }), page({ ...row, status: "pending" }),
      page({ ...row, status: "refunded" }), page({ ...row, status: "charged_back" }),
      page({ ...row, transaction_amount_refunded: 1 }), { ...page(row), paging: { total: 2, limit: 50, offset: 0 } },
      page(row, { ...row, id: 5678 })][Number(reference.split("-").at(-1))];
  };
  assert.deepEqual(await runMercadoPagoRecheck(),
    { candidates: 8, checked: 8, paid: 0, unchanged: 3, review: 5, errors: 0, limited: false });
  assert.equal(reconcile.mock.callCount(), 0);
});

test("a transient provider failure cannot cache a 503 across a same-slot retry", async () => {
  search = () => { throw new Error("test error"); };
  assert.equal((await runMercadoPagoRecheck()).errors, 1);
  search = reference => page(approved(reference));
  assert.equal((await runMercadoPagoRecheck()).paid, 1);
  assert.equal(requested.length, 2);
});

test("isolates transient errors without leaking details and retries the next due slot", async () => {
  orders.push(pending(2));
  search = reference => {
    if (reference === orders[0].orderNumber) throw new Error("private provider details");
    return page(approved(reference));
  };
  const result = await runMercadoPagoRecheck();
  assert.equal(result.errors, 1);
  assert.equal(result.paid, 1);
  assert.doesNotMatch(JSON.stringify(result), /RG-|private|synthetic|1234/);
  orders[1].payment.status = "PAID";
  now += 15 * minute;
  search = reference => page(approved(reference));
  assert.equal((await runMercadoPagoRecheck()).paid, 1);
  assert.equal(requested.at(-1), orders[0].orderNumber);
});

test("the eight-order cap leaves room for older retries, then stops launching lookups at the time budget", async () => {
  orders = Array.from({ length: 24 }, (_, i) => pending(i, i < 12 ? 5 : 20));
  const result = await runMercadoPagoRecheck();
  assert.equal(result.checked, 8);
  assert.equal(result.limited, true);
  assert.equal(requested.filter(reference => orders.slice(0, 12).some(order => order.orderNumber === reference)).length, 4);
  now += 15 * minute;
  search = () => { now += 10_000; return page(); };
  const slow = await runMercadoPagoRecheck();
  assert.equal(slow.checked, 3);
  assert.equal(slow.limited, true);
});

test("a still-unpaid order has bounded opportunities over the first day despite cron jitter", async () => {
  orders = [pending(1, 5), pending(2, 19.99)];
  now += 13 * minute;
  search = () => page();
  for (let i = 0; i < 100; i++) {
    await runMercadoPagoRecheck();
    now += (i % 2 ? 14 : 16) * minute;
  }
  for (const order of orders) {
    assert.equal(requested.filter(reference => reference === order.orderNumber).length, 8);
  }
  assert.equal(reconcile.mock.callCount(), 0);
});
