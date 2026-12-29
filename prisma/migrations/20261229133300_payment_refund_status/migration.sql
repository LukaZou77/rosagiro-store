CREATE TABLE "PaymentRefund" (
    "paymentId" TEXT NOT NULL,
    "providerPaymentId" VARCHAR(30) NOT NULL,
    "state" VARCHAR(16) NOT NULL,
    "paidCents" INTEGER NOT NULL,
    "refundedCents" INTEGER NOT NULL DEFAULT 0,
    "pendingCents" INTEGER NOT NULL DEFAULT 0,
    "refunds" JSONB,
    "reason" VARCHAR(48),
    "verifiedAt" TIMESTAMP(3),
    "checkedAt" TIMESTAMP(3) NOT NULL,
    "nextCheckAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "PaymentRefund_pkey" PRIMARY KEY ("paymentId"),
    CONSTRAINT "PaymentRefund_amounts_check" CHECK (
        "paidCents" > 0 AND "refundedCents" >= 0 AND "pendingCents" >= 0
        AND "refundedCents" <= "paidCents" - "pendingCents"
        AND ("refundedCents" = 0 OR "verifiedAt" IS NOT NULL)
    ),
    CONSTRAINT "PaymentRefund_state_check" CHECK (
        "state" IN ('REVIEW','DISPUTE') OR
        ("state" = 'FULL' AND "refundedCents" = "paidCents") OR
        ("state" = 'PARTIAL' AND "refundedCents" > 0 AND "refundedCents" < "paidCents") OR
        ("state" = 'PROCESSING' AND "pendingCents" > 0) OR
        ("state" = 'NONE' AND "refundedCents" = 0 AND "pendingCents" = 0)
    )
);
CREATE UNIQUE INDEX "PaymentRefund_providerPaymentId_key" ON "PaymentRefund"("providerPaymentId");
CREATE INDEX "PaymentRefund_nextCheckAt_idx" ON "PaymentRefund"("nextCheckAt");
ALTER TABLE "PaymentRefund" ADD CONSTRAINT "PaymentRefund_paymentId_fkey"
    FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
