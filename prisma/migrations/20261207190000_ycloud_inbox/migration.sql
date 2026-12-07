CREATE TABLE "YCloudInboundMessage" (
  "id" BIGSERIAL NOT NULL,
  "eventId" TEXT NOT NULL,
  "providerMessageId" TEXT NOT NULL,
  "sender" TEXT NOT NULL,
  "recipient" TEXT NOT NULL,
  "messageType" TEXT NOT NULL,
  "message" JSONB NOT NULL,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "YCloudInboundMessage_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "YCloudInboundMessage_eventId_key" ON "YCloudInboundMessage"("eventId");
CREATE UNIQUE INDEX "YCloudInboundMessage_providerMessageId_key" ON "YCloudInboundMessage"("providerMessageId");
CREATE INDEX "YCloudInboundMessage_recipient_id_idx" ON "YCloudInboundMessage"("recipient", "id");
