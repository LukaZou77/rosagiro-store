ALTER TABLE "Product"
  ADD COLUMN "promotionEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "promotionPackagePriceCents" INTEGER;
