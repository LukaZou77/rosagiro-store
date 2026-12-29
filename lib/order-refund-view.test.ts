import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { OrderRefundSummary } from "@/components/OrderRefundSummary";
import { orderRefundView, orderRefundSelect } from "./order-refund-view";
import { money } from "./money";

const verifiedAt = new Date("2026-12-28T15:00:00Z");
const refund = {
  providerPaymentId: "9712385666", state: "PARTIAL", paidCents: 10001, refundedCents: 4567, pendingCents: 0, verifiedAt
};
const payment = {
  provider: "MERCADO_PAGO", status: "PAID", providerStatus: "approved", providerPaymentId: refund.providerPaymentId,
  paidAt: verifiedAt, amountCents: refund.paidCents, syncError: "private error", refund
};
const order = { payment, totalCents: refund.paidCents };
function view(changes: Partial<typeof refund>, locale: "zh-CN" | "pt-BR" = "pt-BR") {
  return orderRefundView({ ...order, payment: { ...payment, refund: { ...refund, ...changes } } }, locale);
}

test("confirmed partial and full refunds show net paid, never fees, identifiers or provider data", () => {
  assert.deepEqual(Object.keys(orderRefundSelect.select),
    ["providerPaymentId", "state", "paidCents", "refundedCents", "pendingCents", "verifiedAt"]);
  const partial = view({});
  assert.equal(partial?.label, "Reembolso parcial");
  assert.deepEqual(partial.amounts, { paid: 10001, refunded: 4567, pending: 0, net: 5434, verifiedAt });
  const html = renderToStaticMarkup(createElement(OrderRefundSummary, { view: partial }));
  for (const amount of [10001, 4567, 5434]) assert.ok(html.includes(money(amount)));
  assert.doesNotMatch(html, /9712385666|private error|2026|<form|<button|<a |já recebeu|foi creditado/);
  const full = view({ state: "FULL", refundedCents: 10001 }, "zh-CN");
  assert.equal(full?.label, "已全额退款");
  assert.equal(full.amounts?.net, 0);
  const admin = renderToStaticMarkup(createElement(OrderRefundSummary, { view: full, admin: true, locale: "zh-CN" }));
  assert.match(admin, /原付款.*累计已退款.*退款后实付.*上次核实时间/);
});

test("pending funds are separate from the verified cumulative refund", () => {
  const mixed = view({ state: "PROCESSING", pendingCents: 34 });
  assert.match(mixed?.label ?? "", /parcial.*andamento/);
  assert.deepEqual(mixed?.amounts, { paid: 10001, refunded: 4567, pending: 34, net: 5434, verifiedAt });
  assert.equal(view({ state: "PROCESSING", refundedCents: 0, pendingCents: 34 })?.amounts?.net, 10001);
  assert.equal(view({ state: "NONE", refundedCents: 0 }), null);
});

test("unverified evidence and mismatched paid amounts do not publish a refund amount", () => {
  for (const changes of [{ paidCents: 9999 }, { refundedCents: -1 }, { refundedCents: 10002 }, { verifiedAt: null }]) {
    const result = orderRefundView({ ...order, payment: { ...payment, refund: { ...refund, ...changes } } });
    assert.equal(result?.label, "Reembolso em análise");
    assert.equal(result.amounts, undefined);
  }
  assert.equal(orderRefundView({ ...order, totalCents: 10000 })?.amounts, undefined);
  assert.equal(orderRefundView({ ...order, payment: { ...payment, paidAt: null } })?.amounts, undefined);
  assert.equal(view({ providerPaymentId: "17733" }), null);
  assert.equal(orderRefundView({ ...order, payment: { ...payment, provider: "SIMULATED" } }), null);
});

test("review and dispute keep prior confirmed funds and legacy alerts retain a safe fallback", () => {
  assert.equal(view({ state: "REVIEW" })?.amounts?.refunded, 4567);
  assert.equal(view({ state: "DISPUTE" })?.label, "Contestação registrada");
  assert.equal(view({ state: "DISPUTE" })?.amounts?.net, 5434);
  const issue = { kind: "PAYMENT_DISPUTE", providerPaymentId: payment.providerPaymentId, providerStatus: "in_mediation" };
  assert.equal(orderRefundView({ ...order, paymentReviewIssues: [issue] })?.label, "Contestação registrada");
  const settled = orderRefundView({
    ...order, payment: { ...payment, refund: { ...refund, state: "FULL", refundedCents: 10001 } },
    paymentReviewIssues: [issue]
  });
  assert.equal(settled?.label, "Reembolso integral");
  assert.match(settled.description, /contestação/);
  assert.equal(orderRefundView({ ...order, payment: { ...payment, refund: null, providerStatusDetail: "partially_refunded" } })?.label,
    "Reembolso a confirmar");
});
