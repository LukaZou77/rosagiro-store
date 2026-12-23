CREATE TABLE "JtCallbackEvent" (
    "eventKey" VARCHAR(64) NOT NULL,
    "accountRef" VARCHAR(64) NOT NULL,
    "kind" VARCHAR(12) NOT NULL,
    "billCode" VARCHAR(32),
    "orderRef" VARCHAR(60),
    "occurredAt" TIMESTAMP(3),
    "fields" JSONB NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "JtCallbackEvent_pkey" PRIMARY KEY ("eventKey"),
    CONSTRAINT "JtCallbackEvent_kind_check" CHECK ("kind" IN ('tracking', 'weight', 'status')),
    CONSTRAINT "JtCallbackEvent_reference_check" CHECK ("billCode" IS NOT NULL OR "orderRef" IS NOT NULL)
);

CREATE INDEX "JtCallbackEvent_accountRef_billCode_occurredAt_idx" ON "JtCallbackEvent"("accountRef", "billCode", "occurredAt");
CREATE INDEX "JtCallbackEvent_accountRef_orderRef_receivedAt_idx" ON "JtCallbackEvent"("accountRef", "orderRef", "receivedAt");
