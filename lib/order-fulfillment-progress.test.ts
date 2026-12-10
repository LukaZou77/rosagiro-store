import assert from "node:assert/strict";
import { test } from "node:test";
import { validateFulfillmentProgress } from "./order-fulfillment-progress";

type CurrentOrder = Parameters<typeof validateFulfillmentProgress>[0];

const pending: CurrentOrder = {
  status: "PAID",
  shippingQuoteStatus: "SEPARATE_PAYMENT",
  stockCheckStatus: "PENDING",
  separateFreightProgress: "AWAITING_QUOTE",
  separateFreightQuotedCents: null,
  fulfillmentProgressVersion: 0
};

function submission({
  version = "0", stock = "CONFIRMED", shipping = "QUOTED", amount = "58,13"
}: { version?: string; stock?: string; shipping?: string; amount?: string } = {}) {
  const form = new FormData();
  form.set("fulfillmentProgressVersion", version);
  form.set("stockCheckStatus", stock);
  form.set("separateFreightProgress", shipping);
  form.set("separateFreightQuotedAmount", amount);
  return form;
}

test("stock and freight can be recorded independently of the product payment", () => {
  assert.deepEqual(validateFulfillmentProgress(pending, submission()), {
    changed: true,
    data: {
      stockCheckStatus: "CONFIRMED",
      separateFreightProgress: "QUOTED",
      separateFreightQuotedCents: 5813
    }
  });

  const result = validateFulfillmentProgress(pending, submission({ stock: "ACTION_REQUIRED", shipping: "NOT_REQUIRED" }));
  assert.deepEqual(result, {
    changed: true,
    data: {
      stockCheckStatus: "ACTION_REQUIRED",
      separateFreightProgress: "NOT_REQUIRED",
      separateFreightQuotedCents: null
    }
  });
});

test("malformed, zero, rounded and overflowing freight amounts are rejected", () => {
  for (const amount of ["", "0,00", "-1", "10,001", "1.234,00", "2e3", "21474836,48"]) {
    assert.match(validateFulfillmentProgress(pending, submission({ amount })).error ?? "", /valor de frete/i);
  }
  assert.ok("data" in validateFulfillmentProgress(pending, submission({ amount: "21474836.47" })));
});

test("revised quotes require new approval and paid freight cannot be edited through the progress form", () => {
  const approved: CurrentOrder = { ...pending, separateFreightProgress: "APPROVED", separateFreightQuotedCents: 5813 };
  assert.ok("error" in validateFulfillmentProgress(approved, submission({ shipping: "PAID", amount: "61,13" })));
  assert.ok("data" in validateFulfillmentProgress(approved, submission({ shipping: "QUOTED", amount: "61,13" })));

  const paid: CurrentOrder = { ...approved, separateFreightProgress: "PAID" };
  assert.ok("error" in validateFulfillmentProgress(paid, submission({ shipping: "QUOTED" })));
  assert.ok("error" in validateFulfillmentProgress(paid, submission({ shipping: "PAID", amount: "61,13" })));
  assert.ok("data" in validateFulfillmentProgress(paid, submission({ shipping: "PAID" })));
});

test("stale and closed orders cannot change fulfillment and legacy shipping fields stay out of the update", () => {
  assert.ok("error" in validateFulfillmentProgress(pending, submission({ version: "2" })));
  assert.ok("error" in validateFulfillmentProgress({ ...pending, status: "SHIPPED" }, submission()));
  assert.ok("error" in validateFulfillmentProgress({ ...pending, status: "CANCELED" }, submission()));
  assert.deepEqual(
    validateFulfillmentProgress({ ...pending, shippingQuoteStatus: "QUOTED" }, submission({ shipping: "PAID" })),
    { changed: true, data: { stockCheckStatus: "CONFIRMED" } }
  );
});
