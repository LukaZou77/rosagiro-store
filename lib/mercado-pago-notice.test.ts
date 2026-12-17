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
  settlements = reads = 0;
  broken = false;
  details = approved;
  process.env.PAYMENT_MODE = "mercado_pago_live";
  process.env.MERCADO_PAGO_ACCESS_TOKEN = "dummy";
  process.env.MERCADO_PAGO_WEBHOOK_SECRET = "test-key";
  process.env.NEXT_PUBLIC_SITE_URL = "https://example.test";
  t.mock.method(globalThis, "fetch", async (url: string) => {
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

test("background verification requires an exact, captured, undisputed, accredited approval", async () => {
  const run = () => check(approved.external_reference, id, 4595, { approvedOnly: true });
  for (const delta of [
    { id: "123" }, { live_mode: false }, { status: "rejected" }, { status: "pending" }, { status: "refunded" },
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
