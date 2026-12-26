import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { separateFreightForOrder } from "./freight-policy";
import type { MercadoPagoCheckoutLookup } from "./mercado-pago-recovery-lookup";
import { createOrderAccessGrant, createPaymentContinuationGrant, orderAccessCookieName } from "./order-access-core";

const secret = "checkout-verification-test-session-secret";
const orderNumber = "RG-VERIFY-1048";
const origin = "https://example.test";
const context = { params: Promise.resolve({ orderNumber }) };
const liveUrl = "https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=TEST";
const providerPaymentId = "73500";

function pendingOrder() {
  return {
    id: "synthetic-order-id",
    orderNumber,
    status: "PENDING_PAYMENT",
    createdAt: new Date(),
    subtotalCents: 62700,
    discountCents: 0,
    shippingCents: 0,
    shippingQuoteStatus: "SEPARATE_PAYMENT",
    shippingQuoteSnapshot: separateFreightForOrder().snapshot,
    totalCents: 62700,
    payment: {
      provider: "MERCADO_PAGO",
      amountCents: 62700,
      status: "PENDING",
      paidAt: null as Date | null,
      providerStatus: null as string | null,
      syncError: null as string | null,
      providerPaymentId: null as string | null,
      continuationVersion: 0,
      providerPreferenceId: "TEST",
      providerInitPoint: liveUrl,
      providerSandboxInitPoint: null,
      providerPayload: { privateNote: "internal provider metadata" }
    },
    paymentReviewIssues: [] as { kind: string; providerPaymentId: string; providerStatus: string }[]
  };
}

function paidOrder() {
  const order = pendingOrder();
  return {
    ...order,
    status: "SHIPPED",
    payment: { ...order.payment, status: "PAID", paidAt: new Date(), providerPaymentId, providerStatus: "approved" }
  };
}

let order: ReturnType<typeof pendingOrder>;
let lookup: () => MercadoPagoCheckoutLookup;
const findUnique = mock.fn(async () => order);
const lookupPayment = mock.fn(async () => lookup());
const reconcilePayment = mock.fn(async () => "paid");
const updatePayment = mock.fn(async () => undefined);
const transaction = { order: { findUnique }, payment: { update: updatePayment }, $queryRaw: async () => [] };

mock.module(new URL("./db.ts", import.meta.url).href, { exports: {
  prisma: { order: { findUnique }, $transaction: async (run: (client: typeof transaction) => unknown) => run(transaction) }
} });
mock.module(new URL("./auth.ts", import.meta.url).href, { exports: { getAdmin: async () => null } });
mock.module(new URL("./mercado-pago.ts", import.meta.url).href, { exports: {
  mercadoPagoConfig: () => ({ accessToken: "synthetic-token", mode: "mercado_pago_live", publicUrl: origin }),
  reconcileMercadoPagoPaymentForOrder: reconcilePayment
} });
mock.module(new URL("./mercado-pago-recovery-lookup.ts", import.meta.url).href, { exports: { lookupMercadoPagoCheckout: lookupPayment } });

const { POST } = await import("../app/pedido/[orderNumber]/pagamento/verificar/route");

beforeEach(() => {
  process.env.SESSION_SECRET = secret;
  order = pendingOrder();
  lookup = () => ({ kind: "in_review" });
  findUnique.mock.resetCalls();
  lookupPayment.mock.resetCalls();
  reconcilePayment.mock.resetCalls();
  updatePayment.mock.resetCalls();
});

function request(grantFor = orderNumber) {
  const orderAccess = `${orderAccessCookieName(grantFor, secret)}=${createOrderAccessGrant(grantFor, secret)}`;
  const continuation = `rg_payment_continuation=${createPaymentContinuationGrant(orderNumber, secret, 0)}`;
  return new Request(`${origin}/pedido/${orderNumber}/pagamento/verificar`, {
    method: "POST",
    headers: { origin, cookie: `${orderAccess}; ${continuation}` }
  });
}

async function assertReview(response: Response) {
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { state: "review" });
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.match(response.headers.get("set-cookie") ?? "", /rg_payment_continuation=;.*Max-Age=0.*HttpOnly/i);
}

test("verification keeps durable refund evidence private and revokes stale continuation on an older settled order", async () => {
  order = paidOrder();
  order.createdAt = new Date("2024-08-01T12:00:00Z");
  order.paymentReviewIssues.push({ kind: "PAYMENT_DISPUTE", providerPaymentId, providerStatus: "refunded" });

  await assertReview(await POST(request(), context));
  assert.equal(lookupPayment.mock.callCount(), 0);
  assert.equal(reconcilePayment.mock.callCount(), 0);
  assert.equal(updatePayment.mock.callCount(), 0);
});

test("verification ignores a dispute on a different provider payment when this order already settled", async () => {
  order = paidOrder();
  order.paymentReviewIssues.push({ kind: "PAYMENT_DISPUTE", providerPaymentId: "73501", providerStatus: "charged_back" });

  const response = await POST(request(), context);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { state: "paid" });
  assert.equal(lookupPayment.mock.callCount(), 0);
});

test("verification rechecks disputes under the order lock before restoring a checkout preference", async () => {
  lookup = () => {
    order.payment.providerPaymentId = providerPaymentId;
    order.paymentReviewIssues.push({ kind: "PAYMENT_DISPUTE", providerPaymentId, providerStatus: "in_mediation" });
    return { kind: "preference", id: "TEST", initPoint: liveUrl, sandboxInitPoint: null };
  };

  await assertReview(await POST(request(), context));
  assert.equal(lookupPayment.mock.callCount(), 1);
  assert.equal(updatePayment.mock.callCount(), 0);
});

test("verification rejects a mismatched order access grant before reading dispute evidence", async () => {
  const response = await POST(request("RG-VERIFY-WRONG"), context);

  assert.equal(response.status, 403);
  assert.equal(response.headers.has("set-cookie"), false);
  assert.equal(findUnique.mock.callCount(), 0);
});

test("a completed handoff invalidates a verification already in progress in another tab", async () => {
  lookup = () => {
    order.payment.continuationVersion++;
    return { kind: "preference", id: "TEST", initPoint: liveUrl, sandboxInitPoint: null };
  };
  const response = await POST(request(), context);
  assert.deepEqual(await response.json(), { state: "expired" });
  assert.equal(updatePayment.mock.callCount(), 0);
  assert.match(response.headers.get("set-cookie") ?? "", /rg_payment_continuation=;.*Max-Age=0/i);
});
