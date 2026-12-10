import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { resolve } from "node:path";
import { beforeEach, mock, test } from "node:test";
import { pathToFileURL } from "node:url";

const moduleUrl = (path: string) => pathToFileURL(resolve(import.meta.dirname, "..", path)).href;
const orderNumber = "RG-EXAMPLE-1";
const paymentId = "1234567";
const approved = {
  id: Number(paymentId), external_reference: orderNumber, currency_id: "BRL", live_mode: true,
  transaction_amount: 45.95, status: "approved", captured: true, date_approved: "2025-01-05T00:00:00Z"
};
function pendingOrder() {
  return {
    id: "order-1", orderNumber, status: "PENDING_PAYMENT", totalCents: 4595,
    payment: { provider: "MERCADO_PAGO", status: "PENDING", paidAt: null as Date | null,
      providerPaymentId: null as string | null, providerStatus: "pending", syncError: null as string | null }
  };
}
type Issue = { orderId: string; providerPaymentId: string; kind: string; expectedCents: number; observedCents: number; providerStatus: string };
const issues = new Map<string, Issue>();
let order = pendingOrder();
let details: Record<string, unknown> = {};
let settlementCalls = 0;
let blocked = false;
let cancelOnSettlement = false;
let winningId = paymentId;
let failIssueWrite = false;
let eventProcessed = false;
const providerUpdates: unknown[] = [];
class OrderError extends Error {}

const prismaMock = {
  $transaction: async (work: (tx: object) => Promise<unknown>) => work(prismaMock),
  $queryRaw: async () => [{ id: order.id }],
  order: { findUnique: async () => ({ ...order, paymentReviewIssues: [...issues.values()].filter(row => row.kind === "PAYMENT_DISPUTE") }) },
  payment: { updateMany: async (args: unknown) => { providerUpdates.push(args); return { count: 1 }; } },
  paymentWebhookEvent: {
    findUnique: async () => null, upsert: async () => ({ id: "event-1" }),
    update: async () => { eventProcessed = true; }
  },
  paymentReviewIssue: { upsert: async ({ create, where, update }: { create: Issue; where: unknown; update: { lastSeenAt: Date } }) => {
    if (failIssueWrite) throw new Error("test storage unavailable");
    const { orderId, providerPaymentId, kind } = create;
    assert.deepEqual(where, { orderId_kind_providerPaymentId: { orderId, providerPaymentId, kind } });
    assert.deepEqual(Object.keys(update), ["lastSeenAt"]);
    const key = JSON.stringify(where);
    if (!issues.has(key)) issues.set(key, create);
  }, updateMany: async ({ where, data }: {
    where: { orderId: string; kind: string; providerPaymentId: string; OR: [{ providerStatus: null }, { providerStatus: { notIn: string[] } }] };
    data: { providerStatus: string };
  }) => {
    const row = [...issues.values()].find(candidate => candidate.orderId === where.orderId &&
      candidate.kind === where.kind && candidate.providerPaymentId === where.providerPaymentId);
    if (row && !where.OR[1].providerStatus.notIn.includes(row.providerStatus)) Object.assign(row, data);
    return { count: row ? 1 : 0 };
  } }
};
mock.module(moduleUrl("lib/db.ts"), { exports: { prisma: prismaMock } });
mock.module(moduleUrl("lib/orders.ts"), { exports: {
  OrderError, markOrderPaid: async () => {
    settlementCalls++;
    if (cancelOnSettlement) order.status = "CANCELED";
    if (blocked || cancelOnSettlement) throw new OrderError("blocked");
    return { ...order, status: "PAID", payment: {
      ...order.payment, status: "PAID", paidAt: new Date(), providerPaymentId: winningId, providerStatus: "approved"
    } };
  }
} });
const { processMercadoPagoWebhook, reconcileMercadoPagoPaymentForOrder } = await import("./mercado-pago");

beforeEach(() => {
  mock.restoreAll();
  order = pendingOrder(); details = { ...approved }; issues.clear(); settlementCalls = 0;
  blocked = false; cancelOnSettlement = false; winningId = paymentId; failIssueWrite = false; eventProcessed = false;
  providerUpdates.length = 0;
  process.env.PAYMENT_MODE = "mercado_pago_live";
  process.env.MERCADO_PAGO_ACCESS_TOKEN = "test-only-token";
  process.env.MERCADO_PAGO_WEBHOOK_SECRET = "test-only-secret";
  process.env.NEXT_PUBLIC_SITE_URL = "https://example.test";
  mock.method(globalThis, "fetch", async () => Response.json(details));
});
const verify = () => reconcileMercadoPagoPaymentForOrder(orderNumber, paymentId, 4595);
async function notify() {
  const signature = createHmac("sha256", "test-only-secret").update(`id:${paymentId};request-id:req-1;ts:123;`).digest("hex");
  return processMercadoPagoWebhook(new Request("https://example.test", { headers: {
    "x-request-id": "req-1", "x-signature": `ts=123,v1=${signature}`
  } }), { id: "event-1", type: "payment", data: { id: paymentId } });
}
const kinds = () => Array.from(issues.values(), row => row.kind);

test("verification records an exact cent mismatch before early review, retaining first evidence across retries", async () => {
  details.transaction_amount = 45.94;
  assert.equal(await verify(), "review");
  details.transaction_amount = 40;
  assert.equal(await verify(), "review");
  assert.equal(settlementCalls, 0);
  assert.deepEqual(kinds(), ["AMOUNT_MISMATCH"]);
  assert.equal([...issues.values()][0].observedCents, 4594);
});

test("review ignores foreign, wrong-mode, wrong-currency and unidentifiable payment details", async () => {
  for (const bad of [{ id: "7654321" }, { id: Number.MAX_SAFE_INTEGER + 1 }, { external_reference: "RG-OTHER" },
    { currency_id: "USD" }, { live_mode: false }, { live_mode: undefined }]) {
    details = { ...approved, transaction_amount: 34.01, ...bad };
    assert.equal(await verify(), "review");
  }
  assert.deepEqual(kinds(), []);
});

test("stored dispute survives a delayed pending webhook, including mediation and partial refunds", async () => {
  for (const status of ["in_mediation", "charged_back", "refunded"]) {
    issues.clear(); details = { ...approved, status };
    await notify();
    details.status = "pending";
    await notify();
    assert.deepEqual(kinds(), ["PAYMENT_DISPUTE"]);
    assert.equal([...issues.values()][0].providerStatus, status);
  }
  for (const refund of [{ transaction_amount_refunded: 0.5 }, { refunds: [{ id: 1 }] }, { status_detail: "partially_refunded" }]) {
    issues.clear(); details = { ...approved, ...refund };
    assert.equal(await verify(), "review");
    assert.deepEqual(kinds(), ["PAYMENT_DISPUTE"]);
  }
});

test("settlement result preserves an alternate confirmed ID and surfaces cancellation racing with checkout", async () => {
  winningId = "98765";
  await notify();
  assert.deepEqual(kinds(), ["MULTIPLE_APPROVALS"]);
  assert.equal([...issues.values()][0].providerPaymentId, paymentId);
  issues.clear(); cancelOnSettlement = true;
  await notify();
  assert.deepEqual(kinds(), ["CANCELED_APPROVAL"]);
});

test("approved detail blocked by buyer verification or settlement records an actionable conflict", async () => {
  details.captured = false;
  assert.equal(await verify(), "review");
  assert.deepEqual(kinds(), ["SETTLEMENT_BLOCKED"]);
  issues.clear(); details = { ...approved }; blocked = true;
  await notify();
  assert.deepEqual(kinds(), ["SETTLEMENT_BLOCKED"]);
});

test("an approval callback needs the same identity and captured payment evidence as buyer verification", async () => {
  for (const fields of [{ captured: false }, { date_approved: null }, { date_approved: "2999-01-01T00:00:00Z" }]) {
    details = { ...approved, ...fields };
    assert.equal((await notify()).body.status, "PAYMENT_REVIEW");
    assert.deepEqual(kinds(), ["SETTLEMENT_BLOCKED"]);
  }
  issues.clear();
  for (const fields of [{ currency_id: "USD" }, { live_mode: false }, { id: "9981" }]) {
    details = { ...approved, ...fields };
    await notify();
  }
  assert.equal(settlementCalls, 0);
  assert.deepEqual(kinds(), []);
});

test("duplicate approvals for the winning ID are normal, while a failed evidence write leaves webhook retryable", async () => {
  await notify();
  assert.deepEqual(kinds(), []);
  eventProcessed = false; details.status = "refunded"; failIssueWrite = true;
  await assert.rejects(notify(), /test storage unavailable/);
  assert.equal(eventProcessed, false);
  failIssueWrite = false;
  await notify();
  assert.equal(eventProcessed, true);
  assert.deepEqual(kinds(), ["PAYMENT_DISPUTE"]);
});

test("webhook partial refunds never settle stock or fulfillment and delayed approvals stay in review", async () => {
  for (const refund of [{ transaction_amount_refunded: 0.5 }, { refunds: [{ id: 1 }] }, { status_detail: "partially_refunded" }]) {
    issues.clear(); details = { ...approved, ...refund };
    assert.equal((await notify()).body.status, "PAYMENT_REVIEW");
    assert.equal(settlementCalls, 0);
    assert.deepEqual(kinds(), ["PAYMENT_DISPUTE"]);
    details = { ...approved };
    assert.equal((await notify()).body.status, "PAYMENT_REVIEW");
    assert.equal(settlementCalls, 0);
    assert.equal(await verify(), "review");
    assert.equal(settlementCalls, 0);
  }
});

test("adjustment evidence promotes to full refund and never regresses under repeated or reordered notifications", async () => {
  for (const statuses of [
    ["approved", "in_mediation", "charged_back", "refunded", "in_mediation", "pending", "approved"],
    ["refunded", "approved", "charged_back", "in_mediation", "refunded"]
  ]) {
    issues.clear();
    for (const status of statuses) {
      details = { ...approved, status, ...(status === "approved" ? { transaction_amount_refunded: 0.5 } : {}) };
      await notify();
    }
    assert.equal(issues.size, 1);
    assert.equal([...issues.values()][0].providerStatus, "refunded");
    assert.equal([...issues.values()][0].observedCents, 4595);
    details = { ...approved };
    assert.equal((await notify()).body.status, "PAYMENT_REVIEW");
    assert.equal(settlementCalls, 0);
  }
});

test("webhooks with wrong payment identity, currency or mode cannot record or apply an adjustment", async () => {
  for (const bad of [{ id: "7654321" }, { id: Number.MAX_SAFE_INTEGER + 1 }, { external_reference: "RG-OTHER" },
    { currency_id: "USD" }, { live_mode: false }, { live_mode: undefined }]) {
    details = { ...approved, status: "refunded", ...bad };
    assert.equal((await notify()).body.status, "PAYMENT_IDENTITY_MISMATCH");
  }
  assert.deepEqual(kinds(), []);
  assert.equal(providerUpdates.length, 0);
  assert.equal(settlementCalls, 0);
});

test("legacy refund evidence survives delayed pending, failed and approved notifications without durable rows", async () => {
  order.payment = { ...order.payment, status: "PAID", paidAt: new Date(), providerPaymentId: paymentId,
    providerStatus: "approved", syncError: "Mercado Pago retornou refunded." };
  for (const status of ["pending", "rejected", "approved"]) {
    details = { ...approved, status };
    assert.equal((await notify()).body.status, "PAYMENT_REVIEW");
  }
  details = { ...approved, transaction_amount: 1 };
  assert.equal((await notify()).body.status, "PAYMENT_REVIEW");
  assert.deepEqual(kinds(), ["AMOUNT_MISMATCH"]);
  assert.equal(providerUpdates.length, 0);
  assert.equal(settlementCalls, 0);
});
