import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { lookupMercadoPagoCheckout } from "./mercado-pago-recovery-lookup";

const input: Parameters<typeof lookupMercadoPagoCheckout>[0] = {
  orderNumber: "RG-20261209-01", totalCents: 7829, existingPreferenceId: null,
  accessToken: "test-placeholder", mode: "mercado_pago_live", publicSiteOrigin: "https://shop.example"
};
const id = "2001-1234-abcd";
const initPoint = `https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=${id}`;
const sandboxInitPoint = `https://sandbox.mercadopago.com/mlb/checkout/pay?pref_id=${id}`;
const item = { id: input.orderNumber, unit_price: "78.29", currency_id: "BRL", quantity: 1 };
const pref = {
  id, external_reference: input.orderNumber, items: [item], init_point: initPoint,
  sandbox_init_point: sandboxInitPoint, site_id: "MLB",
  notification_url: `${input.publicSiteOrigin}/api/webhooks/mercado-pago`,
  back_urls: Object.fromEntries(["success", "failure", "pending"].map(status =>
    [status, `${input.publicSiteOrigin}/pedido/${input.orderNumber}?mp=${status}`]))
};
const paid = {
  id: 123, external_reference: input.orderNumber, status: "approved", currency_id: "BRL",
  transaction_amount: "78.290", live_mode: true, transaction_amount_refunded: 0
};
const review = { kind: "in_review" };
const recovered = { kind: "preference", id, initPoint, sandboxInitPoint };

function payments(...results: unknown[]) {
  return { paging: { total: results.length, limit: 50, offset: 0 }, results };
}
function preferences(...elements: unknown[]) {
  return { total: elements.length, next_offset: elements.length, elements };
}

function provider(t: TestContext, ...responses: unknown[]) {
  const urls: URL[] = [];
  t.mock.method(globalThis, "fetch", async (url: URL, options: RequestInit) => {
    assert.equal(url.origin, "https://api.mercadopago.com");
    assert.equal(options.method, "GET");
    assert.equal(options.redirect, "error");
    assert.equal(options.cache, "no-store");
    assert.equal(new Headers(options.headers).get("authorization"), "Bearer test-placeholder");
    assert.ok(options.signal);
    assert.ok(responses.length, "unexpected provider call");
    urls.push(url);
    const response = responses.shift();
    return response instanceof Response ? response : Response.json(response);
  });
  return urls;
}

test("discovers a single preference using the exact order then validates its detail", async (t) => {
  const urls = provider(t, payments(), preferences({ id }), pref);
  assert.deepEqual(await lookupMercadoPagoCheckout(input), recovered);
  assert.deepEqual(urls.map(url => url.pathname), ["/v1/payments/search", "/checkout/preferences/search", `/checkout/preferences/${id}`]);
  for (const url of urls.slice(0, 2)) {
    assert.equal(url.searchParams.get("external_reference"), input.orderNumber);
    assert.equal(url.searchParams.get("offset"), "0");
  }
});

test("reads the exact saved preference and never substitutes another result", async (t) => {
  const urls = provider(t, payments(), { ...pref, id: "other" });
  assert.deepEqual(await lookupMercadoPagoCheckout({ ...input, existingPreferenceId: id }), review);
  assert.deepEqual(urls.map(url => url.pathname), ["/v1/payments/search", `/checkout/preferences/${id}`]);
});

test("approved and processing candidates require one clear matching payment; detail is settled upstream", async (t) => {
  for (const status of ["approved", "pending", "authorized", "in_process", "in_mediation"]) {
    provider(t, [payments({ ...paid, id: 100, status: "rejected" }, { ...paid, status, live_mode: undefined })]);
    assert.deepEqual(await lookupMercadoPagoCheckout(input), {
      kind: status === "approved" ? "paid" : "processing", paymentId: "123"
    });
  }
});

test("holds partial pages, contradictory matches, duplicate IDs and unresolved payment activity", async (t) => {
  for (const result of [
    {}, [], { results: [] }, { ...payments(paid), paging: { total: 2, offset: 0, limit: 50 } },
    { ...payments(), paging: { total: 0, offset: 1, limit: 50 } }, payments(paid, paid),
    payments(paid, { ...paid, id: 234, status: "pending" }), payments({ ...paid, captured: false }),
    ...[
      { external_reference: "RG-other" }, { currency_id: "USD" }, { live_mode: false },
      { notification_url: "https://example.test" }, { metadata: { order_number: "RG-other" } },
      { status_detail: "partially_refunded" },
      { transaction_amount: "78.291" }, { transaction_amount_refunded: 0.01 },
      { id: 9007199254740992 }, { status: "refunded" }, { status: "charged_back" },
      { status: "unrecognized" }
    ].map(fields => payments({ ...paid, ...fields }))
  ]) {
    provider(t, result);
    assert.deepEqual(await lookupMercadoPagoCheckout(input), review);
  }
});

test("only clear failed payments allow the original preference lookup to continue", async (t) => {
  for (const status of ["rejected", "cancelled", "canceled"]) {
    provider(t, payments({ ...paid, status }), preferences());
    assert.deepEqual(await lookupMercadoPagoCheckout(input), { kind: "not_found" });
  }
});

test("resolves failed search rows without a mode from the exact payment before resuming the saved preference", async (t) => {
  const saved = { ...input, existingPreferenceId: id };
  for (const status of ["rejected", "cancelled", "canceled"]) {
    const row = { ...paid, status, live_mode: undefined };
    const detail = { ...row, transaction_amount: 78.29, live_mode: true };
    const urls = provider(t, payments(row), detail, pref);
    assert.deepEqual(await lookupMercadoPagoCheckout(saved), recovered);
    assert.deepEqual(urls.map(url => url.pathname), ["/v1/payments/search", "/v1/payments/123", `/checkout/preferences/${id}`]);
    for (const fields of [{ live_mode: false }, { id: 5 }, { status: "pending" }, { transaction_amount_refunded: 1 }]) {
      provider(t, payments(row), { ...detail, ...fields });
      assert.deepEqual(await lookupMercadoPagoCheckout(saved), review);
    }
  }
});

test("holds ambiguous or incomplete preference searches and unsafe details", async (t) => {
  for (const page of [
    {}, { total: 2, elements: [{ id }] }, { ...preferences({ id }), next_offset: -1 },
    preferences({ id }, { id: "other" }), preferences({ id, external_reference: "RG-other" }),
    preferences({ id: "../invalid" })
  ]) {
    provider(t, payments(), page);
    assert.deepEqual(await lookupMercadoPagoCheckout(input), review);
  }
  for (const detail of [
    { external_reference: "RG-other" }, { metadata: { order_number: "RG-other" } }, { total_amount: 78.30 },
    { site_id: "MLA" }, { live_mode: false }, { items: [{ ...item, currency_id: "ARS" }] },
    { items: [{ ...item, quantity: 2 }] }, { items: [{ ...item, unit_price: "78.28" }] },
    { items: [{ ...item, id: "another" }] }, { shipments: { cost: 1 } }, { shipments: { mode: "me2" } },
    { preference_expired: true }, { expires: true }, { expiration_date_to: "2020-01-01T12:00:00Z" },
    { back_urls: { ...pref.back_urls, failure: "https://othershop.example/" } },
    { notification_url: "https://othershop.example/api/webhooks/mercado-pago" }, { init_point: sandboxInitPoint },
    { init_point: initPoint.replace(id, "other") }, { init_point: initPoint.replace("/checkout/v1/redirect", "/away") },
    { init_point: initPoint + "&pref_id=" + id }, { init_point: initPoint.replace("www.", "foo@www.") }
  ]) {
    provider(t, payments(), { ...pref, ...detail });
    assert.deepEqual(await lookupMercadoPagoCheckout({ ...input, existingPreferenceId: id }), review);
  }
});

test("only returns a valid URL for the configured checkout mode", async (t) => {
  const sandbox = { ...input, mode: "mercado_pago_sandbox" as const, existingPreferenceId: id };
  provider(t, payments(), { ...pref, init_point: null, live_mode: false });
  assert.deepEqual(await lookupMercadoPagoCheckout(sandbox), { ...recovered, initPoint: null });
  provider(t, payments(), { ...pref, sandbox_init_point: null });
  assert.deepEqual(await lookupMercadoPagoCheckout(sandbox), review);
});

test("unavailable or malformed provider responses cannot become a negative search", async (t) => {
  provider(t, new Response("error", { status: 500 }));
  await assert.rejects(lookupMercadoPagoCheckout(input));
  provider(t, payments(), new Response("not-json", { status: 200 }));
  await assert.rejects(lookupMercadoPagoCheckout(input));
  provider(t, payments(), new Response("", { status: 404 }));
  await assert.rejects(lookupMercadoPagoCheckout({ ...input, existingPreferenceId: id }));
});
