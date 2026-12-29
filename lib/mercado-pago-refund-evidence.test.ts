import assert from "node:assert/strict";
import test from "node:test";
import { preservesConfirmedRefunds, readRefundEvidence } from "./mercado-pago-refund-evidence";

const expected = { providerPaymentId: "123456", collectorId: "1122", orderNumber: "RG-EXAMPLE", paidCents: 202020 };
const first = { id: 12, payment_id: 123456, amount: 937.80, status: "approved" };
const second = { id: 29, payment_id: 123456, amount: 18.60, status: "approved" };
const receipt = {
  id: 123456, live_mode: true, operation_type: "regular_payment", currency_id: "BRL",
  external_reference: "RG-EXAMPLE", transaction_amount: 2020.20, collector_id: 1122, status: "approved",
  status_detail: "partially_refunded", transaction_amount_refunded: 956.40, refunds: [first, second]
};
const read = (changes = {}, list: unknown = [first, second]) => readRefundEvidence(expected, { ...receipt, ...changes }, list);

test("multiple approved refunds are cumulative and repeated ids are idempotent", () => {
  const partial = read({}, [first, second, { ...first, id: "12" }])!;
  assert.equal(partial.state, "PARTIAL");
  assert.equal(partial.refundedCents, 95640);
  assert.equal(partial.refunds.length, 2);
  const rest = { ...first, id: 99, amount: 1063.80 };
  const full = read({ status: "refunded", status_detail: "refunded", transaction_amount_refunded: 2020.20 },
    [first, second, rest])!;
  assert.equal(full.state, "FULL");
  assert.equal(full.refundedCents, 202020);
  assert.equal(preservesConfirmedRefunds(partial, full), true);
  assert.equal(preservesConfirmedRefunds(full, partial), false);
  assert.equal(preservesConfirmedRefunds(partial, { ...full, refunds: full.refunds.slice(1) }), false);
});

test("only approved amounts affect sales, disputes and pending refunds have separate states", () => {
  const open = { ...first, id: 30, amount: 100, status: "in_process" };
  const mixed = read({}, [first, second, open, { ...open, id: 31, status: "rejected" }])!;
  assert.equal(mixed.state, "PROCESSING");
  assert.equal(mixed.refundedCents, 95640);
  assert.equal(mixed.pendingCents, 10000);
  const unrefunded = { refunds: [], transaction_amount_refunded: 0, status_detail: "accredited" };
  assert.equal(read(unrefunded, [open])?.state, "PROCESSING");
  assert.equal(read(unrefunded, [{ ...open, status: "cancelled" }])?.state, "NONE");
  for (const status of ["charged_back", "in_mediation"]) {
    assert.equal(read({ ...unrefunded, status }, [])?.state, "DISPUTE");
  }
});

test("no amount is published for cross-order, merchant, environment or refund conflicts", () => {
  for (const delta of [{ id: 99 }, { collector_id: 123 }, { transaction_amount: 50 }, { transaction_amount: 2020.201 },
    { live_mode: false }, { metadata: { order_number: "RG-OTHER" } }, { external_reference: "RG-OTHER" },
    { operation_type: "card_validation" }, { currency_id: "USD" }, { transaction_amount_refunded: 956.41 },
    { status: "refunded" }, { refunds: [{}] }, { status: "rejected" }]) assert.equal(read(delta), null);
  for (const part of [{ amount: -1 }, { amount: 18.601 }, { amount: "18.60" }, { id: 12 }, { id: null },
    { status: "unknown" }, { payment_id: "123" }, { currency_id: "USD" }]) {
    assert.equal(read({}, [first, { ...second, ...part }]), null);
  }
  assert.equal(read({}, [first, second, { ...second, status: "in_process" }]), null);
  assert.equal(read({}, [first, second, { ...second, id: 25, amount: 1500, status: "pending" }]), null);
  assert.equal(read({}, {}), null);
});
