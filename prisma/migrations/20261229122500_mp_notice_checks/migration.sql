-- Independent from the order, payment, and signed event ledgers.
CREATE TABLE "MercadoPagoNoticeCheck" (
    "paymentId" VARCHAR(30) NOT NULL,
    "outcome" VARCHAR(24) NOT NULL,
    "reason" VARCHAR(48) NOT NULL,
    "occurrences" INTEGER NOT NULL DEFAULT 0,
    "alertedAt" TIMESTAMP(3),
    "checkedAt" TIMESTAMP(3),
    "auditStatus" VARCHAR(16),
    "auditAttempts" INTEGER NOT NULL DEFAULT 0,
    "auditAt" TIMESTAMP(3),
    "auditSummary" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MercadoPagoNoticeCheck_pkey" PRIMARY KEY ("paymentId"),
    CONSTRAINT "MercadoPagoNoticeCheck_id_shape" CHECK ("paymentId" ~ '^[1-9][0-9]{0,29}$')
);
CREATE INDEX "MercadoPagoNoticeCheck_auditStatus_auditAt_idx"
    ON "MercadoPagoNoticeCheck"("auditStatus", "auditAt");
