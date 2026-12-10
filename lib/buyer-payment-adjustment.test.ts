import assert from "node:assert/strict";
import { test } from "node:test";
import { buyerPaymentAdjustmentSelect, deriveBuyerPaymentAdjustment } from "./buyer-payment-adjustment";

const payment = {
  provider: "MERCADO_PAGO", status: "PAID", paidAt: new Date(),
  providerPaymentId: "1234567", providerStatus: "approved", syncError: null
};
const issue = (providerStatus: string | null, providerPaymentId = payment.providerPaymentId) => ({
  kind: "PAYMENT_DISPUTE", providerStatus, providerPaymentId
});

test("normal approvals are not refunds and the projection excludes provider payload and customer data", () => {
  assert.equal(deriveBuyerPaymentAdjustment({ payment }), null);
  assert.equal(deriveBuyerPaymentAdjustment({ payment: null }), null);
  assert.deepEqual(Object.keys(buyerPaymentAdjustmentSelect.payment.select),
    ["provider", "status", "paidAt", "providerPaymentId", "providerStatus", "syncError"]);
});

test("durable partial-refund evidence survives approved or delayed pending provider status", () => {
  for (const providerStatus of ["approved", "pending", "rejected"]) {
    const result = deriveBuyerPaymentAdjustment({
      payment: { ...payment, providerStatus }, paymentReviewIssues: [issue("approved")]
    });
    assert.equal(result?.kind, "refund_recorded");
    assert.equal(result?.label, "Reembolso registrado");
    assert.doesNotMatch(result?.description ?? "", /total|integral|recebeu|creditado|R\$/i);
  }
});

test("full refund, mediation and chargeback override normal approval without promising bank arrival", () => {
  for (const status of ["refunded", "in_mediation", "charged_back"]) {
    const expected = status === "refunded" ? "refunded" : "dispute";
    assert.equal(deriveBuyerPaymentAdjustment({ payment, paymentReviewIssues: [issue(status)] })?.kind, expected);
    assert.equal(deriveBuyerPaymentAdjustment({ payment: { ...payment, providerStatus: status } })?.kind, expected);
    assert.equal(deriveBuyerPaymentAdjustment({
      payment: { ...payment, syncError: `Mercado Pago retornou ${status}.` }
    })?.kind, expected);
  }
});

test("other payment IDs and non-dispute issue kinds cannot relabel a winning payment", () => {
  assert.equal(deriveBuyerPaymentAdjustment({ payment, paymentReviewIssues: [issue("refunded", "9876543")] }), null);
  assert.equal(deriveBuyerPaymentAdjustment({
    payment, paymentReviewIssues: [{ ...issue("refunded"), kind: "AMOUNT_MISMATCH" }]
  }), null);
  assert.equal(deriveBuyerPaymentAdjustment({
    payment: { ...payment, provider: "SIMULATED", providerStatus: "refunded" },
    paymentReviewIssues: [issue("refunded")]
  }), null);
});

test("unsettled adjusted attempts without a saved ID conservatively require review", () => {
  assert.equal(deriveBuyerPaymentAdjustment({
    payment: { ...payment, providerPaymentId: null }, paymentReviewIssues: [issue("refunded")]
  })?.kind, "dispute");
  assert.equal(deriveBuyerPaymentAdjustment({ payment, paymentReviewIssues: [issue(null)] })?.kind, "dispute");
  assert.equal(deriveBuyerPaymentAdjustment({
    payment: { ...payment, syncError: "Unrelated error mentioning refunded" }
  }), null);
});

test("a different adjusted attempt holds an unsettled payment without falsely calling it refunded", () => {
  const adjustment = deriveBuyerPaymentAdjustment({
    payment: { ...payment, status: "PENDING", paidAt: null, providerStatus: "rejected" },
    paymentReviewIssues: [issue("refunded", "9876543")]
  });
  assert.equal(adjustment?.kind, "dispute");
  assert.equal(adjustment?.label, "Pagamento em análise");
  assert.doesNotMatch(adjustment?.description ?? "", /reembolso/i);
});
