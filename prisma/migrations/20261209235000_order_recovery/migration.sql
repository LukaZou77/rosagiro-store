CREATE TABLE "OrderRecoveryChallenge" (
    "tokenHash" VARCHAR(64) NOT NULL,
    "codeHash" VARCHAR(64) NOT NULL,
    "whatsappDigits" VARCHAR(13) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "verifiedAt" TIMESTAMP(3),
    CONSTRAINT "OrderRecoveryChallenge_pkey" PRIMARY KEY ("tokenHash")
);

CREATE UNIQUE INDEX "OrderRecoveryChallenge_codeHash_key" ON "OrderRecoveryChallenge"("codeHash");
CREATE INDEX "OrderRecoveryChallenge_expiresAt_idx" ON "OrderRecoveryChallenge"("expiresAt");
CREATE INDEX "Order_recovery_phone_createdAt_idx"
ON "Order" (regexp_replace("customerPhone", '[^0-9]', '', 'g'), "createdAt" DESC, "orderNumber" DESC);
