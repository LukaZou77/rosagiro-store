ALTER TABLE "Product"
  ADD COLUMN "minimumOrderPackages" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "modelSelectionRequired" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Product" ADD CONSTRAINT "Product_minimumOrderPackages_check"
  CHECK ("minimumOrderPackages" >= 1);
ALTER TABLE "Order" ADD COLUMN "customerNote" TEXT;
