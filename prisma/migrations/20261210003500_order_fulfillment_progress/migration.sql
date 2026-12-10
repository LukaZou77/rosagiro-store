BEGIN;

CREATE TYPE "OrderStockCheckStatus" AS ENUM ('PENDING', 'CONFIRMED', 'ACTION_REQUIRED');
CREATE TYPE "SeparateFreightProgress" AS ENUM ('AWAITING_QUOTE', 'QUOTED', 'APPROVED', 'PAID', 'NOT_REQUIRED');

ALTER TABLE "Order"
    ADD COLUMN "stockCheckStatus" "OrderStockCheckStatus" NOT NULL DEFAULT 'PENDING',
    ADD COLUMN "separateFreightProgress" "SeparateFreightProgress" NOT NULL DEFAULT 'AWAITING_QUOTE',
    ADD COLUMN "separateFreightQuotedCents" INTEGER,
    ADD COLUMN "fulfillmentProgressVersion" INTEGER NOT NULL DEFAULT 0,
    ADD CONSTRAINT "Order_separate_freight_requires_quote"
        CHECK (
            ("separateFreightProgress" IN ('AWAITING_QUOTE', 'NOT_REQUIRED') AND "separateFreightQuotedCents" IS NULL)
            OR
            ("separateFreightProgress" IN ('QUOTED', 'APPROVED', 'PAID')
                AND "separateFreightQuotedCents" IS NOT NULL AND "separateFreightQuotedCents" > 0)
        );

COMMIT;
