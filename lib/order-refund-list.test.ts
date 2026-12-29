import assert from "node:assert/strict";
import { mock, test } from "node:test";

const date = new Date("2026-12-01T10:00:00Z");
const token = "a".repeat(64);
let verified = false;
let reads = 0;
const providerPaymentId = "123457891234";
const payment = {
  amountCents: 10000, status: "PAID", paidAt: date, provider: "MERCADO_PAGO", providerStatus: "approved",
  providerPaymentId, syncError: "private",
  refund: { providerPaymentId, state: "PARTIAL", paidCents: 10000, refundedCents: 1122, pendingCents: 0, verifiedAt: date }
};
mock.module(new URL("./db.ts", import.meta.url).href, { exports: { prisma: {
  orderRecoveryChallenge: { findFirst: async () => ({
    whatsappDigits: "5511988888888", expiresAt: date, verifiedAt: verified ? date : null
  }) },
  $queryRaw: async () => [{ id: "internal", orderNumber: "RG-TEST", createdAt: date }],
  order: { findMany: async ({ where }: { where: { id: { in: string[] } } }) => {
    reads++;
    assert.deepEqual(where.id.in, ["internal"]);
    return [{ id: "internal", payment, totalCents: 10000 }];
  } }
} } });
const { consultOrderRecovery } = await import("./order-recovery");

test("only a verified WhatsApp session sees a refund label, never amounts or internal identifiers", async () => {
  const lookup = () => consultOrderRecovery(token, "test-secret", { cursor: null, orderNumber: null });
  const pending = await lookup();
  assert.ok("state" in pending && pending.state === "pending");
  assert.equal(reads, 0);
  verified = true;
  assert.deepEqual(await lookup(), {
    state: "verified", nextCursor: null,
    orders: [{ orderNumber: "RG-TEST", createdAt: date.toISOString(), refundLabel: "Reembolso parcial" }]
  });
  assert.equal(reads, 1);
});
