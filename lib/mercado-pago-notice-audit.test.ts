import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";

const paymentId = "998877";
const payment = { id: 998877, status: "approved", live_mode: true, currency_id: "BRL", external_reference: "RG-TEST",
  collector_id: 111, transaction_amount: 102.23, transaction_amount_refunded: 20.12, payment_method_id: "pix",
  status_detail: "partially_refunded", refunds: [{}], payer: { email: "private@example.test" } };
const refund = { status: "approved", amount: 20.12, payment_id: 998877, date_created: "2026-12-12T14:30:00Z" };
let signed = true;
let linked = true;
let attempts = 0;
let detail: Record<string, unknown>;
let refunds: unknown;
let status: string;
let summary: Record<string, unknown> | undefined;
let outcome: string | undefined;
const requests: string[] = [];
const ledger = {
  findMany: async () => [{ paymentId, auditAttempts: attempts }],
  updateMany: async ({ data }: { data: { outcome?: string; auditStatus?: string; auditSummary?: Record<string, unknown> } }) => {
    if (data.outcome) outcome = data.outcome;
    if (data.auditStatus) status = data.auditStatus;
    if (data.auditSummary) summary = data.auditSummary;
    return { count: 1 };
  }
};
const model = {
  paymentWebhookEvent: { findFirst: async () => signed ? { id: "event" } : null },
  payment: { findUnique: async () => linked ? { id: "local", provider: "MERCADO_PAGO", amountCents: 10223,
    order: { orderNumber: "RG-TEST", totalCents: 10223 } } : null },
  paymentReviewIssue: { findFirst: async () => null },
  mercadoPagoNoticeCheck: ledger,
  $queryRaw: async () => [{ present: true }],
  $transaction: (fn: (tx: unknown) => Promise<void>) => fn({ mercadoPagoNoticeCheck: ledger })
};
mock.module(new URL("./db.ts", import.meta.url).href, { exports: { prisma: model } });
mock.module(new URL("./mercado-pago.ts", import.meta.url).href, { exports: {
  mercadoPagoConfig: () => ({ mode: "mercado_pago_live", accessToken: "dummy", publicUrl: "https://example.test" })
} });
const { auditQueuedNotices } = await import("./mercado-pago-notice-audit");

beforeEach(t => {
  assert.ok("mock" in t);
  signed = linked = true;
  detail = { ...payment };
  attempts = 0;
  refunds = [refund];
  summary = undefined;
  outcome = undefined;
  status = "QUEUED";
  requests.length = 0;
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    const u = new URL(url);
    assert.equal(options.method, "GET");
    assert.equal(options.redirect, "error");
    assert.equal(u.origin, "https://api.mercadopago.com");
    requests.push(u.pathname);
    if (u.pathname === "/users/me") return Response.json({ id: 111 });
    if (u.pathname.endsWith("/refunds")) return Response.json(refunds);
    assert.equal(u.pathname, "/v1/payments/" + paymentId);
    return Response.json(detail);
  });
});

test("audit reconciles a linked Pix against its refund list and stores only a bounded projection", async () => {
  await auditQueuedNotices();
  assert.equal(status, "DONE");
  assert.equal(summary?.sameOrder, true);
  assert.equal(summary?.method, "pix");
  assert.equal(summary?.refundedCents, 2012);
  assert.equal(summary?.refundLookup, "CHECKED");
  assert.deepEqual(summary?.refunds, [{ status: "approved", cents: 2012, at: "2026-12-12T14:30:00.000Z" }]);
  assert.doesNotMatch(JSON.stringify(summary), /private|dummy|RG-TEST|998877/);
});

test("a linked Pix with a conflicting amount keeps refund evidence but unrelated refunds do not count", async () => {
  detail.transaction_amount = 10;
  refunds = [{ ...refund, payment_id: 123 }];
  await auditQueuedNotices();
  assert.equal(status, "QUEUED");
  assert.equal(summary?.sameOrder, false);
  assert.equal(summary?.refundLookup, "UNVERIFIED");
  assert.equal(summary?.refundedCents, 2012);
  assert.equal(summary?.refunds, undefined);
});

test("foreign unlinked payment never triggers a refund list lookup", async () => {
  linked = false;
  detail = { ...payment, collector_id: 555, external_reference: null, status: "rejected" };
  await auditQueuedNotices();
  assert.equal(status, "DONE");
  assert.equal(summary?.payee, "EXTERNAL");
  assert.equal(summary?.field, "MISSING_REFERENCE");
  assert.equal(requests.some(path => path.endsWith("/refunds")), false);
});

test("audit distinguishes a zero card validation from an unverified payment even without a collector", async () => {
  linked = false;
  detail = { ...payment, collector_id: null, external_reference: null, payment_method_id: "master",
    payment_type_id: "credit_card", transaction_amount: 0, transaction_amount_refunded: 0, refunds: [],
    status_detail: "accredited", operation_type: "card_validation" };
  await auditQueuedNotices();
  assert.equal(outcome, "CARD_VALIDATION");
  assert.equal(summary?.amountCents, 0);
  detail.transaction_amount = 100;
  await auditQueuedNotices();
  assert.equal(outcome, "REVIEW");
  assert.equal(summary?.amountCents, 10000);
  assert.equal(requests.some(path => path.endsWith("/refunds")), false);
});

test("invalid signature evidence or a different payment ID never completes the audit", async () => {
  signed = false;
  await auditQueuedNotices();
  assert.equal(requests.length, 0);
  assert.equal(status, "QUEUED");
  signed = true;
  detail.id = 888;
  attempts = 2;
  await auditQueuedNotices();
  assert.equal(status, "FAILED");
  assert.equal(summary, undefined);
  attempts = 3;
  await auditQueuedNotices();
  assert.equal(requests.length, 1);
  assert.equal(status, "FAILED");
});
