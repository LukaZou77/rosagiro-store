import assert from "node:assert/strict";
import { resolve } from "node:path";
import { beforeEach, mock, test } from "node:test";
import { pathToFileURL } from "node:url";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { OrderStockCheckStatus, SeparateFreightProgress } from "@/src/generated/prisma/client";
import { money } from "./money";
import { separateFreightForOrder } from "./freight-policy";
import {
  createOrderAccessGrant,
  createPaymentContinuationGrant,
  orderAccessCookieName,
  PAYMENT_CONTINUATION_SECONDS
} from "./order-access-core";
import {
  checkoutPaymentActionHeader, checkoutPaymentProviderHeader, checkoutPaymentStatusHeader,
  simulatedPaymentConfirmedStatus, simulatedPaymentPendingStatus
} from "./payments";

const secret = "checkout-resume-test-session-secret";
const orderNumber = "RG-RESUME-1001";
const trackingUrl = `https://example.test/pedido/${orderNumber}`;
const liveUrl = "https://www.mercadopago.com/mla/checkout/start?pref_id=TEST";
const sandboxUrl = "https://sandbox.mercadopago.com.br/checkout/v1/redirect?pref_id=TEST";
const cookieName = orderAccessCookieName(orderNumber, secret);
const moduleUrl = (path: string) => pathToFileURL(resolve(import.meta.dirname, "..", path)).href;
const context = { params: Promise.resolve({ orderNumber }) };
let order: ReturnType<typeof fixture> | null;
let reads: number;
let hasDetailGrant: boolean;

function fixture() {
  return {
    id: "fixture-order-id",
    orderNumber,
    status: "PENDING_PAYMENT",
    customerName: "Cliente Teste",
    subtotalCents: 62300,
    discountCents: 0,
    totalCents: 62300,
    items: [],
    paymentReviewIssues: [] as Array<{ kind: "PAYMENT_DISPUTE"; providerPaymentId: string; providerStatus: string | null }>,
    street: "Rua das Acácias", number: "19-B", complement: "Bloco 3, apto. 04" as string | null,
    district: "Vila Nova", city: "São Paulo", state: "SP", cep: "01234000",
    addressMatchFormatted: null as string | null,
    addressMatchMessage: null as string | null,
    addressMatchStatus: "NOT_CHECKED",
    shippingMethod: "PADRAO",
    shippingQuoteStatus: "SEPARATE_PAYMENT",
    shippingQuoteSnapshot: separateFreightForOrder().snapshot as ReturnType<typeof separateFreightForOrder>["snapshot"] | null,
    shippingCents: 0,
    shippingWeightGrams: 0,
    stockCheckStatus: "PENDING" as OrderStockCheckStatus,
    separateFreightProgress: "AWAITING_QUOTE" as SeparateFreightProgress,
    separateFreightQuotedCents: null as number | null,
    payment: {
      provider: "MERCADO_PAGO",
      amountCents: 62300,
      status: "PENDING",
      continuationVersion: 0,
      method: "PIX",
      paidAt: null as Date | null,
      syncError: null as string | null,
      providerStatus: null as string | null,
      providerPaymentId: null as string | null,
      providerPreferenceId: "TEST" as string | null,
      providerInitPoint: liveUrl as string | null,
      providerSandboxInitPoint: sandboxUrl as string | null
    }
  };
}

const orderDb = { findUnique: async () => { reads++; return order; } };
const transaction = {
  order: orderDb, $queryRaw: async () => [],
  payment: { updateMany: async ({ where }: { where: { continuationVersion: number } }) => {
    if (!order || order.payment.continuationVersion !== where.continuationVersion) return { count: 0 };
    order.payment.continuationVersion++;
    return { count: 1 };
  } }
};
mock.module(moduleUrl("lib/db.ts"), { exports: {
  prisma: { order: orderDb, $transaction: (run: (tx: typeof transaction) => unknown) => run(transaction) }
} });
mock.module(moduleUrl("lib/auth.ts"), { exports: { getAdmin: async () => null } });
mock.module("next/headers", { exports: {
  cookies: async () => ({
    get: (name: string) => hasDetailGrant && name === cookieName ? { value: createOrderAccessGrant(orderNumber, secret) } : undefined
  })
} });
mock.module(moduleUrl("lib/catalog.ts"), { exports: { getCategories: async () => [] } });
mock.module(moduleUrl("lib/store-profile.ts"), { exports: {
  getStoreProfile: async () => ({ whatsapp: "+5511912345678" }),
  getPublicPixPaymentAccount: () => null,
  pixPaymentAccountFromPayload: () => null
} });
mock.module(moduleUrl("components/StoreShell.tsx"), { exports: {
  StoreShell: ({ children }: { children: ReactNode }) => createElement("main", null, children)
} });
mock.module(moduleUrl("components/OrderConversionTracker.tsx"), { exports: { OrderConversionTracker: () => null } });
mock.module(moduleUrl("components/PixPaymentInfo.tsx"), { exports: { PixPaymentInfo: () => null } });
mock.module(moduleUrl("components/WhatsAppLink.tsx"), { exports: {
  WhatsAppLink: ({ href, children }: { href: string; children: ReactNode }) => createElement("a", { href }, children)
} });
mock.module(moduleUrl("components/MercadoPagoPaymentRecovery.tsx"), { exports: {
  MercadoPagoPaymentRecovery: ({ initialStatus }: { initialStatus: string }) =>
    createElement("div", { "data-payment-recovery": initialStatus }),
} });
mock.module("next/link", { exports: {
  default: ({ href, children }: { href: string; children: ReactNode }) => createElement("a", { href }, children)
} });

const { GET, HEAD } = await import("../app/pedido/[orderNumber]/pagamento/route");
const { default: OrderPage } = await import("../app/pedido/[orderNumber]/page");
const { default: LocalPaymentPage } = await import("../app/pagamento-simulado/[orderNumber]/page");

beforeEach(() => {
  process.env.SESSION_SECRET = secret;
  process.env.PAYMENT_MODE = "mercado_pago_live";
  order = fixture();
  reads = 0;
  hasDetailGrant = true;
});

function request(grantFor?: string, method = "GET", continuation?: string) {
  const cookies = grantFor
    ? [`${orderAccessCookieName(grantFor, secret)}=${createOrderAccessGrant(grantFor, secret)}`]
    : [];
  if (continuation) cookies.push(`rg_payment_continuation=${continuation}`);
  return new Request(`${trackingUrl}/pagamento`, { headers: { cookie: cookies.join("; ") }, method });
}

function verifiedRequest() {
  return request(orderNumber, "GET", createPaymentContinuationGrant(orderNumber, secret, order?.payment.continuationVersion ?? 0));
}

test("two verified tabs open a single checkout, and the next verification can resume the same order", async () => {
  const firstTab = verifiedRequest();
  const secondTab = verifiedRequest();
  const replies = await Promise.all([GET(firstTab, context), GET(secondTab, context)]);
  assert.deepEqual(replies.map((res) => res.headers.get("location")).sort(), [liveUrl, trackingUrl].sort());
  assert.equal((await GET(verifiedRequest(), context)).headers.get("location"), liveUrl);
});

test("resuming a payment requires the matching order grant before reading payment data", async () => {
  for (const grant of [undefined, "RG-DIFFERENT-1001"]) {
    const response = await GET(request(grant), context);
    assert.equal(response.status, 403);
    assert.equal(response.headers.get("location"), null);
  }
  assert.equal(reads, 0);
});

test("the payment status check gives no information without a matching order grant", async () => {
  for (const grant of [undefined, "RG-DIFFERENT-1001"]) {
    const response = await HEAD(request(grant, "HEAD"), context);
    assert.equal(response.status, 403);
    assert.equal(response.headers.get(checkoutPaymentStatusHeader), null);
    assert.equal(response.headers.get(checkoutPaymentActionHeader), null);
    assert.equal(response.headers.get("location"), null);
  }
  assert.equal(reads, 0);
});

test("a pending bank transfer has one WhatsApp handoff for the matching order, including old payment links", async () => {
  order = fixture();
  Object.assign(order.payment, {
    method: "SIMULATED", provider: "SIMULATED", providerPreferenceId: null, providerInitPoint: null, providerSandboxInitPoint: null
  });
  const response = await HEAD(request(orderNumber, "HEAD"), context);
  assert.equal(response.headers.get(checkoutPaymentStatusHeader), "PENDING");
  assert.equal(response.headers.get(checkoutPaymentActionHeader), "WHATSAPP");
  assert.equal(response.headers.get(checkoutPaymentProviderHeader), null);
  for (const render of [OrderPage, LocalPaymentPage]) {
    const html = renderToStaticMarkup(await render(context));
    assert.match(html, /Finalizar pelo WhatsApp/);
    assert.match(html, /confirmar o estoque e o frete/);
    const links = [...html.matchAll(/href="(https:\/\/wa\.me\/[^"]+)"/g)];
    assert.equal(links.length, 1);
    const href = new URL(links[0][1]);
    assert.equal(href.pathname, "/5511912345678");
    const message = href.searchParams.get("text")!;
    assert.ok(message.includes(orderNumber));
    assert.match(message, /estoque e o frete/);
    assert.doesNotMatch(message, /comprovante|Cliente Teste|Acácias|01234000|https:/);
  }
});

test("local Pix, test, failed, paid and closed orders never request a transfer", async () => {
  const local = fixture();
  const payment = { ...local.payment, method: "SIMULATED", provider: "SIMULATED", providerPreferenceId: null, providerInitPoint: null, providerSandboxInitPoint: null };
  for (const state of [
    { ...local, payment: { ...payment, method: "PIX" } },
    { ...local, payment: { ...payment, providerStatus: simulatedPaymentPendingStatus } },
    { ...local, payment: { ...payment, status: "FAILED" } },
    { ...local, payment: { ...payment, status: "PAID", paidAt: new Date() } },
    { ...local, payment: { ...payment, paidAt: new Date() } },
    { ...local, payment, status: "CANCELED" },
    { ...local, payment, status: "SHIPPED" }
  ]) {
    order = state;
    const response = await HEAD(request(orderNumber, "HEAD"), context);
    assert.equal(response.headers.get(checkoutPaymentActionHeader), null);
    assert.doesNotMatch(renderToStaticMarkup(await OrderPage(context)), /Finalizar pelo WhatsApp/);
    assert.doesNotMatch(renderToStaticMarkup(await LocalPaymentPage(context)), /Finalizar pelo WhatsApp/);
  }
});

test("the payment status check reflects the saved preference, approval and cancellation without returning a URL", async () => {
  const pending = fixture();
  const paidAt = new Date();
  const expectedStates = [
    { order: pending, status: "MERCADO_PAGO" },
    { order: { ...pending, payment: { ...pending.payment, providerStatus: "in_process", providerPaymentId: "73500" } }, status: "PROCESSING" },
    { order: { ...pending, payment: { ...pending.payment, providerStatus: "in_process" } }, status: "REVIEW" },
    { order: { ...pending, payment: { ...pending.payment, providerPreferenceId: null } }, status: "PENDING" },
    { order: { ...pending, payment: { ...pending.payment, status: "PAID", paidAt } }, status: "PAID" },
    { order: { ...pending, status: "CANCELED" }, status: "CANCELED" },
    { order: { ...pending, payment: { ...pending.payment, status: "PAID", paidAt, provider: "SIMULATED", providerStatus: simulatedPaymentConfirmedStatus } }, status: "TEST_CONFIRMED" }
  ];

  for (const state of expectedStates) {
    order = state.order;
    const response = await HEAD(request(orderNumber, "HEAD"), context);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get(checkoutPaymentStatusHeader), state.status);
    assert.equal(response.headers.get(checkoutPaymentActionHeader), null);
    assert.equal(response.headers.get(checkoutPaymentProviderHeader), state.order.payment.provider === "MERCADO_PAGO" ? "MERCADO_PAGO" : null);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(response.headers.get("location"), null);
    assert.equal(await response.text(), "");
  }
});

test("a saved preference needs a fresh continuation grant for this order", async () => {
  const wrongOrder = createPaymentContinuationGrant("RG-DIFFERENT-1001", secret, 0);
  const now = Date.now() - PAYMENT_CONTINUATION_SECONDS * 1000 - 1;
  const expired = createPaymentContinuationGrant(orderNumber, secret, 0, { now });
  const wrongPurpose = createOrderAccessGrant(orderNumber, secret);
  for (const grant of [undefined, wrongOrder, expired, wrongPurpose]) {
    assert.equal((await GET(request(orderNumber, "GET", grant), context)).headers.get("location"), trackingUrl);
  }
  assert.equal(reads, 0);
});

test("a pending order resumes only the saved Mercado Pago URL for the active mode", async () => {
  const live = await GET(verifiedRequest(), context);
  assert.equal(live.status, 307);
  assert.equal(live.headers.get("location"), liveUrl);
  assert.equal(live.headers.get("cache-control"), "private, no-store");
  assert.equal(live.headers.get("referrer-policy"), "no-referrer");
  assert.match(live.headers.get("set-cookie") || "", /rg_payment_continuation=;.*Max-Age=0.*HttpOnly/i);

  Reflect.set(process.env, "NODE_ENV", "test");
  process.env.PAYMENT_MODE = "mercado_pago_sandbox";
  assert.equal((await GET(verifiedRequest(), context)).headers.get("location"), sandboxUrl);
  order!.payment.providerSandboxInitPoint = null;
  assert.equal((await GET(verifiedRequest(), context)).headers.get("location"), trackingUrl);
  process.env.PAYMENT_MODE = "manual";
  assert.equal((await GET(verifiedRequest(), context)).headers.get("location"), trackingUrl);
});

test("a stale resume link is safe after payment, cancellation, or absence of a valid saved URL", async () => {
  const denied = [
    null,
    { ...fixture(), status: "CANCELED" },
    { ...fixture(), status: "FULFILLING" },
    { ...fixture(), status: "SHIPPED" },
    { ...fixture(), payment: { ...fixture().payment, status: "PAID", paidAt: new Date() } },
    ...[
      { providerPreferenceId: null },
      { providerInitPoint: null },
      { providerInitPoint: sandboxUrl },
      { providerStatus: "pending", providerPaymentId: "73500" },
      { providerStatus: "charged_back", providerPaymentId: "73500" },
      { providerInitPoint: "http://www.mercadopago.com.br/checkout" },
      { providerInitPoint: "https://www.mercadopago.com.br.evil.example/checkout" },
      { providerInitPoint: "https://user@www.mercadopago.com.br/checkout" }
    ].map((payment) => ({ ...fixture(), payment: { ...fixture().payment, ...payment } }))
  ];
  for (const state of denied) {
    order = state;
    assert.equal((await GET(verifiedRequest(), context)).headers.get("location"), trackingUrl);
  }
  assert.equal(reads, denied.length);
});

test("the order page offers verification before any continuation", async () => {
  const html = renderToStaticMarkup(await OrderPage(context));
  assert.doesNotMatch(html, new RegExp(`href="/pedido/${orderNumber}/pagamento"`));
  assert.match(html, /data-payment-recovery="unknown"/);
  assert.ok(!html.includes(liveUrl));
  assert.match(html, /Copiar número do pedido/);
  assert.match(html, new RegExp(`<input[^>]*readonly=""[^>]*value="${orderNumber}"`, "i"));
  assert.match(html, /Pagamento dos produtos/);
  assert.match(html, /Aguardando registro da conferência/);
  assert.match(html, /Frete à parte.*Aguardando registro da cotação/);
  assert.ok(!html.includes(money(0)));
  const supportHref = /href="(https:\/\/wa\.me\/[^"]+)"/.exec(html)?.[1];
  assert.ok(supportHref);
  const supportUrl = new URL(supportHref);
  assert.equal(supportUrl.pathname, "/5511912345678");
  assert.equal(supportUrl.searchParams.get("text"), `Oi, gostaria de falar sobre o frete do pedido ${orderNumber}.`);
});

test("an unauthorized order page links to recovery without loading or showing a private order", async () => {
  hasDetailGrant = false;
  const html = renderToStaticMarkup(await OrderPage(context));
  assert.ok(html.includes(`href="/acompanhar-pedido?pedido=${orderNumber}"`));
  assert.match(html, /mesmo sem o número/);
  assert.match(html, /Falar com atendimento/);
  assert.doesNotMatch(html, /Cliente Teste|Copiar número do pedido/);
  assert.equal(reads, 0);
});

test("buyer sees the address entered at checkout even when the validator omits the apartment", async () => {
  for (const status of ["VALIDATED", "NEEDS_REVIEW", "DISABLED"]) {
    order!.addressMatchStatus = status;
    order!.addressMatchFormatted = status === "DISABLED" ? null : "Rua das Acácias, São Paulo, Brasil";
    order!.addressMatchMessage = status === "DISABLED" ? "Google Maps API key não configurada" : null;
    const html = renderToStaticMarkup(await OrderPage(context));
    for (const part of ["Rua das Acácias, 19-B", "Bloco 3, apto. 04", "Vila Nova", "São Paulo", "01234-000"]) {
      assert.ok(html.includes(part), `Missing saved address part: ${part}`);
    }
    assert.doesNotMatch(html, /API key|Rua das Acácias, São Paulo, Brasil/);
  }
  hasDetailGrant = false;
  assert.doesNotMatch(renderToStaticMarkup(await OrderPage(context)), /Acácias|Bloco 3|01234-000/);
});

test("pickup and older orders keep the applicable address without a fabricated delivery destination", async () => {
  Object.assign(order!, { shippingMethod: "RETIRADA_LOCAL", complement: null });
  const pickup = renderToStaticMarkup(await OrderPage(context));
  assert.match(pickup, /Endereço informado no pedido/);
  assert.ok(pickup.includes("Rua das Acácias, 19-B</strong>"));
  Object.assign(order!, {
    street: "", number: "", city: "", district: "", state: "", cep: "",
    addressMatchFormatted: "Endereço histórico de teste"
  });
  assert.match(renderToStaticMarkup(await OrderPage(context)), /Endereço histórico de teste/);
});

test("the pending order page offers verification when no preference was recorded", async () => {
  order!.payment.providerPreferenceId = null;
  const pending = renderToStaticMarkup(await OrderPage(context));
  assert.match(pending, /data-payment-recovery="unknown"/);
  assert.doesNotMatch(pending, /Continuar pagamento no Mercado Pago/);

  order!.payment.providerStatus = "in_process";
  order!.payment.providerPaymentId = "73500";
  const processing = renderToStaticMarkup(await OrderPage(context));
  assert.match(processing, /data-payment-recovery="processing"/);
  assert.doesNotMatch(processing, /Continuar pagamento no Mercado Pago/);
});

test("paid and canceled order pages hide payment actions even with a saved link", async () => {
  order!.payment.status = "PAID";
  order!.payment.paidAt = new Date();
  const paid = renderToStaticMarkup(await OrderPage(context));
  assert.match(paid, /<h1>Pagamento confirmado\.<\/h1>/);
  assert.doesNotMatch(paid, /data-payment-recovery|Continuar pagamento no Mercado Pago|Conferir pagamento pelo WhatsApp/);

  order = { ...fixture(), status: "CANCELED" };
  const canceled = renderToStaticMarkup(await OrderPage(context));
  assert.doesNotMatch(canceled, /data-payment-recovery|Continuar pagamento no Mercado Pago|Conferir pagamento pelo WhatsApp/);
});

test("the authorized order keeps a live payment status as a delayed confirmation arrives without a return URL", async () => {
  const pending = renderToStaticMarkup(await OrderPage(context));
  assert.match(pending, /<span role="status"><\/span>/);
  order!.status = "FULFILLING";
  Object.assign(order!.payment, { status: "PAID", paidAt: new Date(), providerStatus: "approved" });
  const settled = renderToStaticMarkup(await OrderPage(context));
  assert.match(settled, /Pedido em separação/);
  assert.match(settled, /<span role="status">[^<]*Pagamento confirmado<\/span>/);
  assert.doesNotMatch(settled, /data-payment-recovery|Continuar pagamento no Mercado Pago/);
});

test("a refund or dispute supersedes payment confirmation without hiding fulfillment", async () => {
  const base = fixture();
  const settledPayment = { ...base.payment, status: "PAID", paidAt: new Date(), providerStatus: "approved", providerPaymentId: "73500" };
  for (const providerStatus of ["refunded", "approved", "charged_back"]) {
    for (const status of ["PAID", "SHIPPED", "CANCELED"]) {
      order = { ...base, status, payment: settledPayment, paymentReviewIssues: [{ kind: "PAYMENT_DISPUTE", providerPaymentId: "73500", providerStatus }] };
      const html = renderToStaticMarkup(await OrderPage(context));
      assert.match(html, providerStatus === "charged_back" ? /Contestação registrada/ : /Reembolso/);
      assert.doesNotMatch(html, /Pagamento confirmado|data-payment-recovery|Continuar pagamento no Mercado Pago/);
      if (status === "SHIPPED") assert.match(html, /<h1>Pedido enviado\.<\/h1>/);
      if (status === "CANCELED") assert.match(html, /<h1>Pedido cancelado\.<\/h1>/);
      const response = await HEAD(request(orderNumber, "HEAD"), context);
      assert.equal(response.headers.get(checkoutPaymentStatusHeader), status === "CANCELED" ? "CANCELED" : "REVIEW");
    }
  }
  order = { ...base, status: "PAID", payment: settledPayment, paymentReviewIssues: [{ kind: "PAYMENT_DISPUTE", providerPaymentId: "99900", providerStatus: "refunded" }] };
  assert.match(renderToStaticMarkup(await OrderPage(context)), /<h1>Pagamento confirmado\.<\/h1>/);
  assert.equal((await HEAD(request(orderNumber, "HEAD"), context)).headers.get(checkoutPaymentStatusHeader), "PAID");
});

test("only authorized buyers see verified net amounts, without a payment retry or lost shipping status", async () => {
  const refund = { state: "PROCESSING", paidCents: 62300, refundedCents: 20012, pendingCents: 100,
    verifiedAt: new Date(), providerPaymentId: "735002334455" };
  Object.assign(order!.payment, {
    status: "PAID", paidAt: new Date(), providerStatus: "approved", providerPaymentId: refund.providerPaymentId, refund
  });
  order!.status = "SHIPPED";
  const html = renderToStaticMarkup(await OrderPage(context));
  assert.match(html, /Pedido enviado\./);
  assert.match(html, /Reembolso parcial.*andamento/);
  for (const cents of [62300, 20012, 42288, 100]) assert.ok(html.includes(money(cents)));
  assert.doesNotMatch(html, /735002334455|Pagamento confirmado|data-payment-recovery|Continuar pagamento/);
  hasDetailGrant = false;
  const denied = renderToStaticMarkup(await OrderPage(context));
  assert.doesNotMatch(denied, /Reembolso|735002334455|Total reembolsado|422,88/);
});

test("a saved payment link returns to order details when the same transaction has a refund", async () => {
  order!.payment.providerPaymentId = "73500";
  order!.paymentReviewIssues = [{ kind: "PAYMENT_DISPUTE", providerPaymentId: "73500", providerStatus: "refunded" }];
  const response = await GET(verifiedRequest(), context);
  assert.equal(response.headers.get("location"), trackingUrl);
  assert.match(response.headers.get("set-cookie") || "", /rg_payment_continuation=;.*Max-Age=0/i);
  assert.doesNotMatch(renderToStaticMarkup(await OrderPage(context)), /data-payment-recovery|Continuar pagamento no Mercado Pago/);
});

test("freight progress follows the recorded amount independently of product payment and stock", async () => {
  const milestones = {
    QUOTED: "Cotação registrada, aguardando sua aprovação",
    APPROVED: "Cotação aprovada",
    PAID: "Pagamento do frete confirmado pela RosaGiro"
  } as const;

  for (const progress of ["QUOTED", "APPROVED", "PAID"] as const) {
    order = { ...fixture(), separateFreightProgress: progress, separateFreightQuotedCents: 4820 };
    const html = renderToStaticMarkup(await OrderPage(context));
    assert.ok(html.includes(milestones[progress]));
    assert.ok(html.includes(money(4820)));
    assert.match(html, /Aguardando registro da conferência/);
    assert.match(html, /data-payment-recovery="unknown"/);
    assert.equal(html.includes("Falar sobre o frete no WhatsApp"), progress !== "PAID");
  }

  order = { ...fixture(), stockCheckStatus: "ACTION_REQUIRED", separateFreightProgress: "NOT_REQUIRED" };
  const needsAdjustment = renderToStaticMarkup(await OrderPage(context));
  assert.match(needsAdjustment, /Precisamos ajustar os itens do pedido/);
  assert.match(needsAdjustment, /Falar sobre os itens no WhatsApp/);
  assert.match(needsAdjustment, /Sem cobrança de frete/);
  assert.doesNotMatch(needsAdjustment, /Falar sobre o frete/);
});

test("closed orders omit unfinished progress and keep previously recorded freight", async () => {
  for (const status of ["CANCELED", "SHIPPED"] as const) {
    order = { ...fixture(), status };
    const html = renderToStaticMarkup(await OrderPage(context));
    assert.match(html, status === "CANCELED" ? /Pedido cancelado/ : /Pedido enviado/);
    assert.doesNotMatch(html, /Aguardando|Frete à parte|data-payment-recovery|Falar sobre o frete/);
  }

  order = { ...fixture(), status: "SHIPPED", stockCheckStatus: "CONFIRMED", separateFreightProgress: "PAID", separateFreightQuotedCents: 5580 };
  const shipped = renderToStaticMarkup(await OrderPage(context));
  assert.match(shipped, /Disponibilidade confirmada pela RosaGiro/);
  assert.match(shipped, /Pagamento do frete confirmado pela RosaGiro/);
  assert.ok(shipped.includes(money(5580)));

  order = {
    ...fixture(), status: "SHIPPED", shippingQuoteStatus: "OK", shippingCents: 3210, shippingWeightGrams: 1200,
    subtotalCents: 59090, shippingQuoteSnapshot: null
  };
  const legacy = renderToStaticMarkup(await OrderPage(context));
  assert.ok(legacy.includes(money(3210)));
  assert.match(legacy, /1,2 kg/);
  assert.doesNotMatch(legacy, /Frete à parte|Falar sobre o frete/);
});
