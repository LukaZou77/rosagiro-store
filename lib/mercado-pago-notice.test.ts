import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { beforeEach, mock, test } from "node:test";
import { legacyReceipt, noticeKind } from "./mercado-pago-notice";

const endpoint = "https://example.test/api/webhooks/mercado-pago";
const id = "1234567";
const approved = {
  id, external_reference: "RG-TEST-1", status: "approved", transaction_amount: 45.95, currency_id: "BRL",
  live_mode: true, captured: true, date_approved: new Date().toISOString(), transaction_amount_refunded: 0,
  status_detail: "accredited"
};
type Row = { id: string; dedupeKey: string; dataId?: string; signatureValid: boolean; processedAt: Date | null };
const events = new Map<string, Row>();
let settlements = 0;
let reads = 0;
let broken = false;
let details: unknown;
let confirmed = true;
let linked = false;
let underReview = false;
let failDiagnostics = false;
const checks = new Map<string, { outcome: string; reason: string; alertedAt?: Date }>();
const checkTable = {
  upsert: async ({ create }: { create: { paymentId: string; outcome: string; reason: string } }) => {
    if (failDiagnostics) throw new Error("missing ledger");
    checks.set(create.paymentId, { ...checks.get(create.paymentId), ...create });
  },
  updateMany: async ({ where, data }: {
    where: { paymentId: string; alertedAt?: null; outcome: { in?: string[] } };
    data: { outcome?: string; alertedAt?: Date };
  }) => {
    const row = checks.get(where.paymentId);
    if (!row || (where.alertedAt === null && row.alertedAt) ||
        (where.outcome.in && !where.outcome.in.includes(row.outcome))) return { count: 0 };
    Object.assign(row, data);
    return { count: 1 };
  }
};
const eventTable = {
  findUnique: async ({ where }: { where: { dedupeKey: string } }) => events.get(where.dedupeKey),
  upsert: async ({ where, create, update }: { where: { dedupeKey: string }; create: Row; update: Partial<Row> }) => {
    if (broken) throw new Error("storage unavailable");
    const key = where.dedupeKey;
    const row = events.get(key);
    const result = row ? Object.assign(row, update) : { ...create, id: key, processedAt: null };
    events.set(key, result);
    return result;
  },
  updateMany: async ({ where, data }: { where: { dedupeKey: string; signatureValid: boolean }; data: Partial<Row> }) => {
    const row = events.get(where.dedupeKey);
    if (row?.signatureValid === where.signatureValid) Object.assign(row, data);
  },
  update: async ({ where, data }: { where: { id: string }; data: Partial<Row> }) =>
    Object.assign(events.get(where.id)!, data)
};
mock.module(new URL("./db.ts", import.meta.url).href, { exports: { prisma: {
  paymentWebhookEvent: eventTable,
  mercadoPagoNoticeCheck: checkTable,
  payment: { findUnique: async () => linked ? { id: "payment" } : null },
  paymentReviewIssue: { findFirst: async () => underReview ? { id: "unresolved" } : null },
  $queryRaw: async () => [{ present: confirmed }],
  order: { findUnique: async () => ({
    id: "order-id", orderNumber: approved.external_reference, status: "PENDING_PAYMENT", totalCents: 4595,
    payment: { provider: "MERCADO_PAGO", status: "PENDING", paidAt: null, providerPaymentId: null }
  }) }
} } });
mock.module(new URL("./orders.ts", import.meta.url).href, { exports: {
  OrderError: class extends Error {},
  markOrderPaid: async () => {
    settlements++;
    return { id: "order-id", orderNumber: approved.external_reference, status: "PAID", totalCents: 4595,
      payment: { provider: "MERCADO_PAGO", status: "PAID", providerPaymentId: id, paidAt: new Date() } };
  }
} });
const { processMercadoPagoWebhook: handle, reconcileMercadoPagoPaymentForOrder: check } = await import("./mercado-pago");
const { POST } = await import("../app/api/webhooks/mercado-pago/route");

beforeEach(t => {
  assert.ok("mock" in t);
  events.clear();
  checks.clear();
  confirmed = true;
  linked = underReview = failDiagnostics = false;
  settlements = reads = 0;
  broken = false;
  details = approved;
  process.env.PAYMENT_MODE = "mercado_pago_live";
  process.env.MERCADO_PAGO_ACCESS_TOKEN = "dummy";
  process.env.MERCADO_PAGO_WEBHOOK_SECRET = "test-key";
  process.env.NEXT_PUBLIC_SITE_URL = "https://example.test";
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url === "https://api.mercadopago.com/users/me") return Response.json({ id: 111 });
    reads++;
    assert.equal(url, "https://api.mercadopago.com/v1/payments/" + id);
    return details instanceof Response ? details : Response.json(details);
  });
});

function signed(hashOverride?: string, bodyId = id, queryId = id) {
  const digest = createHmac("sha256", "test-key").update("id:" + queryId + ";request-id:req;ts:123;").digest("hex");
  return handle(new Request(endpoint + "?type=payment&data.id=" + queryId, { headers: {
    "x-request-id": "req", "x-signature": "ts=123,v1=" + (hashOverride ?? digest)
  } }), { id: 777, type: "payment", action: "payment.updated", data: { id: bodyId } });
}

for (const topic of ["payment", "merchant_order"]) test("IPN is recorded once without order access: " + topic, async () => {
  for (const requestId of ["one", "two"]) {
    const body = { topic, resource: topic === "payment" ? id : "https://api.mercadolibre.com/merchant_orders/" + id };
    const res = await POST(new Request(endpoint + "?id=" + id + "&topic=" + topic, {
      method: "POST", body: JSON.stringify(body), headers: { "x-request-id": requestId, "x-signature": "ts=123,v1=bad" }
    }));
    assert.equal(res.status, 200);
    assert.equal((await res.json()).status, "IPN_RECEIVED");
  }
  assert.equal(events.size, 1);
  const [event] = events.values();
  assert.equal(noticeKind(event), "legacy");
  assert.equal(event.signatureValid, false);
  assert.equal(event.processedAt, null);
  assert.equal(reads + settlements, 0);
});

test("malformed notifications and IPN lookalikes cannot use the receipt path", async () => {
  const body = { topic: "payment", resource: id };
  for (const suffix of ["", "&id=0", "&id=88", "&id=1234567&id=8", "&id=1234567&data.id=1234567"]) {
    assert.equal(legacyReceipt(new URL(endpoint + "?topic=payment" + suffix), body), null);
  }
  const url = new URL(endpoint + "?topic=payment&id=" + id);
  assert.equal(legacyReceipt(url, { ...body, data: { id } }), null);
  assert.equal(legacyReceipt(url, { ...body, resource: "https://example.test/" + id }), null);
  for (const invalid of ["null", "[]", "{"]) {
    assert.equal((await POST(new Request(url, { method: "POST", body: invalid }))).status, 400);
  }
  broken = true;
  assert.equal((await POST(new Request(url, { method: "POST", body: JSON.stringify(body) }))).status, 500);
  assert.equal(events.size + reads + settlements, 0);
});

test("wrong or conflicting signatures never suppress valid delivery or overwrite a completed receipt", async () => {
  assert.equal((await signed("ab".repeat(32))).httpStatus, 401);
  assert.equal((await signed(undefined, "998")).httpStatus, 401);
  assert.equal(reads, 0);
  assert.equal((await signed()).body.status, "PAID");
  assert.equal((await signed("broken")).httpStatus, 401);
  assert.equal((await signed(undefined, "7777", "7777")).httpStatus, 409);
  assert.equal((await signed()).body.status, "DUPLICATE");
  assert.deepEqual([...events.values()].map(noticeKind).sort(), ["processed", "rejected"]);
  assert.equal(settlements, 1);
  assert.equal(reads, 1);
});

test("old rejected row plus a transient failure or damaged detail cannot swallow a genuine retry", async () => {
  const key = "mercado_pago:777";
  const old = { id: key, dedupeKey: key, signatureValid: false, processedAt: new Date() };
  assert.equal(noticeKind(old), "historical");
  events.set(key, old);
  for (details of [new Response("{}", { status: 503 }), new Response("{"), {}, { ...approved, status: "" }]) {
    await assert.rejects(signed);
    assert.equal(noticeKind(events.get(key)!), "pending");
  }
  details = { ...approved, id: "11", status: "rejected" };
  assert.equal((await signed()).httpStatus, 502);
  assert.equal(settlements, 0);
  details = approved;
  assert.equal((await signed()).body.status, "PAID");
  assert.equal((await signed()).body.status, "DUPLICATE");
  assert.equal(settlements, 1);
});

test("only provider-confirmed foreign receipts without any RG link are acknowledged, never paid", async () => {
  const other = { ...approved, collector_id: 222, external_reference: null };
  details = other;
  confirmed = false;
  await assert.rejects(signed);
  confirmed = true;
  linked = true;
  await assert.rejects(signed);
  linked = false;
  for (const delta of [{ metadata: { order_number: "RG-1" } }, { notification_url: endpoint },
    { collector_id: 111 }, { id: "99" }, { live_mode: false }, { currency_id: "USD" },
    { status: "" }, { transaction_amount: null }, { collector_id: null }]) {
    details = { ...other, ...delta };
    await assert.rejects(signed);
  }
  assert.equal([...events.values()][0].processedAt, null);
  details = other;
  failDiagnostics = true;
  await assert.rejects(signed);
  assert.equal([...events.values()][0].processedAt, null);
  failDiagnostics = false;
  const result = await signed();
  assert.equal(result.httpStatus, 200);
  assert.equal(result.body.status, "EXTERNAL_RECEIPT");
  assert.equal(checks.get(id)?.outcome, "EXTERNAL");
  assert.equal((await signed()).body.status, "DUPLICATE");
  assert.equal(settlements, 0);
});

const validation = { ...approved, operation_type: "card_validation", payment_type_id: "credit_card",
  payment_method_id: "master", transaction_amount: 0, refunds: [], external_reference: null };
for (const status of ["approved", "rejected"]) test("verified zero card validation never settles: " + status, async t => {
  const warnings = t.mock.method(console, "warn", () => {});
  details = { ...validation, status, status_detail: status === "approved" ? "accredited" : "cc_rejected_bad_filled_security_code" };
  assert.equal((await signed("bad")).httpStatus, 401);
  assert.equal(reads, 0);
  warnings.mock.resetCalls();
  const result = await signed();
  assert.equal(result.httpStatus, 200);
  assert.equal(result.body.status, "CARD_VALIDATION");
  assert.equal(checks.get(id)?.outcome, "CARD_VALIDATION");
  assert.equal(checks.get(id)?.alertedAt, undefined);
  assert.equal((await signed()).body.status, "DUPLICATE");
  assert.equal(warnings.mock.callCount(), 0);
  assert.equal(settlements, 0);
});

test("conflicting verification cannot acknowledge a validation, claim an order or mask a later payment", async () => {
  for (const delta of [
    { ...approved }, { transaction_amount: 1 }, { transaction_amount: "0" }, { collector_id: 222 }, { collector_id: 111 },
    { payment_method_id: "visa" }, { status: "rejected", status_detail: "cc_rejected_high_risk" },
    { id: "99" }, { live_mode: false }, { currency_id: "USD" }, { payment_type_id: "bank_transfer" },
    { external_reference: "RG-1" }, { metadata: { order_id: "x" } }, { metadata: { orderId: "x" } },
    { notification_url: endpoint }, { transaction_amount_refunded: 1 }, { status_detail: "partially_refunded" },
    { status: "in_mediation" }, { refunds: [{}] }
  ]) {
    details = { ...validation, ...delta };
    assert.equal((await signed()).httpStatus, 502);
  }
  details = validation;
  linked = true;
  assert.equal((await signed()).httpStatus, 502);
  linked = false;
  underReview = true;
  assert.equal((await signed()).httpStatus, 502);
  underReview = false;
  failDiagnostics = true;
  await assert.rejects(signed);
  assert.equal([...events.values()][0].processedAt, null);
  assert.equal(settlements, 0);
  failDiagnostics = false;
  details = approved;
  assert.equal((await signed()).body.status, "PAID");
  assert.equal(settlements, 1);
});

test("distinct deliveries for one payment raise one alert and a later valid delivery still settles", async t => {
  const warnings = t.mock.method(console, "warn", () => {});
  const deliver = (event: number) => {
    const digest = createHmac("sha256", "test-key").update("id:" + id + ";request-id:req;ts:123;").digest("hex");
    return POST(new Request(endpoint + "?type=payment&data.id=" + id, {
      method: "POST", headers: { "x-request-id": "req", "x-signature": "ts=123,v1=" + digest },
      body: JSON.stringify({ id: event, type: "payment", action: "payment.created", user_id: 222, data: { id } })
    }));
  };
  for (let i = 0; i < 6; i++) {
    details = i === 0 ? new Response("{}", { status: 503 }) : { ...approved, external_reference: null, collector_id: 111 };
    assert.equal((await deliver(i + 1)).status, 502);
    assert.equal(checks.get(id)?.outcome, i === 0 ? "PROVIDER_ERROR" : "INCOMPLETE");
  }
  assert.equal(warnings.mock.callCount(), 1);
  assert.equal(events.size, 6);
  assert.equal(settlements, 0);
  assert.equal([...events.values()].every(row => row.processedAt === null), true);
  details = approved;
  assert.equal((await deliver(6)).status, 200);
  assert.equal(checks.get(id)?.outcome, "RESOLVED");
  assert.equal((await deliver(6)).status, 200);
  assert.equal(settlements, 1);
});

test("background verification requires an exact, captured, undisputed, accredited approval", async () => {
  const run = () => check(approved.external_reference, id, 4595, { approvedOnly: true });
  for (const delta of [
    { operation_type: "card_validation" }, { id: "123" }, { live_mode: false }, { status: "rejected" }, { status: "pending" }, { status: "refunded" },
    { captured: false }, { status_detail: undefined }, { transaction_amount_refunded: undefined },
    { transaction_amount_refunded: 0.01 }, { refunds: [{}] }, { currency_id: "USD" }, { transaction_amount: 45.96 },
    { external_reference: "RG-OTHER" }, { metadata: { order_number: "RG-OTHER" } }, { notification_url: "https://example.org" }
  ]) {
    details = { ...approved, ...delta };
    assert.equal(await run(), "review");
  }
  assert.equal(settlements, 0);
  details = approved;
  assert.equal(await run(), "paid");
  assert.equal(settlements, 1);
});
