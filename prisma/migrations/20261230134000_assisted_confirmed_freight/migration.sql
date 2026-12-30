ALTER TABLE "AssistedProposal"
  ADD COLUMN "freightCep" VARCHAR(8),
  ADD COLUMN "freightCents" INTEGER,
  ADD COLUMN "freightDays" INTEGER,
  ADD COLUMN "freightApprovedAt" TIMESTAMP(3),
  ADD COLUMN "freightApprovedBy" TEXT,
  ADD CONSTRAINT "AssistedProposal_freight_complete" CHECK (
    num_nonnulls("freightCep", "freightCents", "freightDays", "freightApprovedAt", "freightApprovedBy") = 0
    OR (
      num_nonnulls("freightCep", "freightCents", "freightDays", "freightApprovedAt", "freightApprovedBy") = 5
      AND "freightCep" ~ '^[0-9]{8}$' AND "freightCep" <> '00000000'
      AND "freightDays" BETWEEN 1 AND 365
      AND "freightCents" > 0 AND "freightCents" <= 2147483647 - "subtotalCents"
    )
  );
