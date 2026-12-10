BEGIN;

CREATE TYPE "PaymentReviewIssueKind" AS ENUM (
    'AMOUNT_MISMATCH', 'CANCELED_APPROVAL', 'MULTIPLE_APPROVALS', 'PAYMENT_DISPUTE', 'SETTLEMENT_BLOCKED'
);

CREATE TABLE "PaymentReviewIssue" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "kind" "PaymentReviewIssueKind" NOT NULL,
    "providerPaymentId" VARCHAR(30) NOT NULL,
    "providerStatus" VARCHAR(40),
    "expectedCents" INTEGER,
    "observedCents" INTEGER,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PaymentReviewIssue_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PaymentReviewIssue_orderId_fkey" FOREIGN KEY ("orderId")
        REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "PaymentReviewIssue_orderId_kind_providerPaymentId_key"
    ON "PaymentReviewIssue"("orderId", "kind", "providerPaymentId");
CREATE INDEX "PaymentReviewIssue_firstSeenAt_idx" ON "PaymentReviewIssue"("firstSeenAt");
CREATE INDEX "PaymentReviewIssue_kind_firstSeenAt_idx" ON "PaymentReviewIssue"("kind", "firstSeenAt");

COMMIT;
