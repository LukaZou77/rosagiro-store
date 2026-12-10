CREATE TABLE "ShoppingStageDay" (
    "eventDate" DATE NOT NULL,
    "stage" VARCHAR(32) NOT NULL,
    "sessionHash" CHAR(64) NOT NULL,
    CONSTRAINT "ShoppingStageDay_pkey" PRIMARY KEY ("eventDate", "stage", "sessionHash")
);
