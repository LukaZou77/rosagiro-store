CREATE TABLE "JtDispatch" (
    "orderId" TEXT NOT NULL,
    "trackingCode" VARCHAR(120) NOT NULL,
    "actualCostCents" INTEGER,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "JtDispatch_pkey" PRIMARY KEY ("orderId"),
    CONSTRAINT "JtDispatch_positive_cost" CHECK ("actualCostCents" > 0),
    CONSTRAINT "JtDispatch_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "JtDispatch_trackingCode_key" ON "JtDispatch"("trackingCode");

CREATE TABLE "JtDispatchRevision" (
    "orderId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "trackingCode" VARCHAR(120) NOT NULL,
    "actualCostCents" INTEGER,
    "adminId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "JtDispatchRevision_pkey" PRIMARY KEY ("orderId", "version"),
    CONSTRAINT "JtDispatchRevision_positive_cost" CHECK ("actualCostCents" > 0),
    CONSTRAINT "JtDispatchRevision_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "JtDispatch"("orderId") ON DELETE CASCADE ON UPDATE CASCADE
);
