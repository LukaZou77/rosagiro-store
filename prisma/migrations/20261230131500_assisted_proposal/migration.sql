CREATE TABLE "AssistedProposal" (
    "token" TEXT NOT NULL,
    "lines" JSONB NOT NULL,
    "subtotalCents" INTEGER NOT NULL,
    "pieces" INTEGER NOT NULL,
    "lineCount" INTEGER NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "orderNumber" TEXT,
    CONSTRAINT "AssistedProposal_pkey" PRIMARY KEY ("token")
);
CREATE UNIQUE INDEX "AssistedProposal_orderNumber_key" ON "AssistedProposal"("orderNumber");
CREATE INDEX "AssistedProposal_createdAt_idx" ON "AssistedProposal"("createdAt");
