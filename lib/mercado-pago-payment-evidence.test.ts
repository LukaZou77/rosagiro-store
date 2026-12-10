import assert from "node:assert/strict";
import test from "node:test";
import { verifyMercadoPagoPaymentEvidence } from "./mercado-pago-payment-evidence";

const expected = {
  orderNumber: "RG-EXAMPLE-001", paymentId: "12345", totalCents: 52560, mode: "mercado_pago_live" as const
};
const approved = {
  id: 12345, external_reference: expected.orderNumber, currency_id: "BRL", live_mode: true,
  transaction_amount: 525.6, status: "approved", captured: true, date_approved: "2025-12-12T10:00:00Z",
  refunds: [], transaction_amount_refunded: 0
};

test("payment verification requires a captured approval for the exact live BRL order and amount", () => {
  assert.equal(verifyMercadoPagoPaymentEvidence(approved, expected), "approved");
  for (const changed of [
    { external_reference: "RG-EXAMPLE-002" }, { id: 12346 }, { id: "0012345" },
    { transaction_amount: 525.605 }, { transaction_amount: 525 }, { currency_id: "USD" },
    { live_mode: false }, { live_mode: undefined }, { captured: false }, { captured: undefined },
    { date_approved: null }, { date_approved: "2999-01-01T00:00:00Z" }
  ]) {
    assert.equal(verifyMercadoPagoPaymentEvidence({ ...approved, ...changed }, expected), "review");
  }
  assert.equal(verifyMercadoPagoPaymentEvidence({ ...approved, live_mode: false }, { ...expected, mode: "mercado_pago_sandbox" }), "approved");
});

test("payment verification distinguishes processing and rejected attempts from refunds and unknown states", () => {
  for (const status of ["pending", "in_process", "authorized", "in_mediation"]) {
    assert.equal(verifyMercadoPagoPaymentEvidence({ ...approved, status, date_approved: null, captured: false }, expected), "processing");
  }
  for (const status of ["rejected", "cancelled", "canceled"]) {
    assert.equal(verifyMercadoPagoPaymentEvidence({ ...approved, status, date_approved: null }, expected), "failed");
  }
  for (const changed of [
    { status: "refunded" }, { status: "charged_back" }, { status: "green" },
    { refunds: [{ id: 1 }] }, { transaction_amount_refunded: 1 },
    { status_detail: "partially_refunded" }, { refunds: {} }, { refunds: "invalid" },
    { transaction_amount_refunded: "1" }, { transaction_amount_refunded: -1 },
    { transaction_amount_refunded: Number.NaN }
  ]) {
    assert.equal(verifyMercadoPagoPaymentEvidence({ ...approved, ...changed }, expected), "review");
  }
});

test("a partial-refund status detail is review even without aggregate refund fields", () => {
  assert.equal(verifyMercadoPagoPaymentEvidence({
    ...approved, status_detail: "partially_refunded", refunds: undefined, transaction_amount_refunded: undefined
  }, expected), "review");
  assert.equal(verifyMercadoPagoPaymentEvidence({ ...approved, status_detail: "accredited" }, expected), "approved");
});
