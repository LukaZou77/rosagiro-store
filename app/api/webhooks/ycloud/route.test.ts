import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mock, test } from "node:test";
import type { YCloudInboundMessageData } from "@/lib/ycloud-webhook";
import { RG_WHATSAPP_RECIPIENT } from "@/lib/ycloud-account";

const SECRET = "synthetic-webhook-test-secret";
const INBOUND_EVENT = {
  id: "evt_inbox_test",
  type: "whatsapp.inbound_message.received",
  whatsappInboundMessage: {
    id: "msg_inbox_test",
    wamid: "wamid.inbox-test",
    from: "+12025550100",
    to: RG_WHATSAPP_RECIPIENT,
    type: "text",
    text: { body: "Synthetic test message" }
  }
};

const events = new Set<string>();
const messages = new Set<string>();
let committed = false;
let failStorage = false;
const transaction = {
  $queryRaw: mock.fn(async () => {}),
  yCloudInboundMessage: {
    createMany: mock.fn(async ({ data }: { data: YCloudInboundMessageData; skipDuplicates: boolean }) => {
      if (events.has(data.eventId) || messages.has(data.providerMessageId)) return { count: 0 };
      events.add(data.eventId);
      messages.add(data.providerMessageId);
      return { count: 1 };
    })
  }
};
const scheduleRgInboxWebPush = mock.fn((message: YCloudInboundMessageData) => {
  assert.equal(committed, true);
  assert.equal(message.recipient, RG_WHATSAPP_RECIPIENT);
});
mock.module(new URL("../../../../lib/db.ts", import.meta.url).href, {
  exports: {
    prisma: {
      $transaction: async (write: (ctx: typeof transaction) => Promise<{ count: number }>) => {
        committed = false;
        if (failStorage) throw new Error("Synthetic database failure");
        const result = await write(transaction);
        committed = true;
        return result;
      }
    }
  }
});
mock.module(new URL("../../../../lib/rg-inbox-webpush.ts", import.meta.url).href, {
  exports: { scheduleRgInboxWebPush }
});
const { POST } = await import("./route");

function deliver(event: object) {
  const body = JSON.stringify(event);
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = createHmac("sha256", SECRET).update(`${timestamp}.`).update(body).digest("hex");
  return POST(new Request("https://example.test/api/webhooks/ycloud", {
    method: "POST",
    headers: { "YCloud-Signature": `t=${timestamp},s=${signature}` },
    body
  }));
}

test("schedules only after the first committed copy of a private inbound message", async context => {
  const old = process.env.YCLOUD_WEBHOOK_SECRET;
  process.env.YCLOUD_WEBHOOK_SECRET = SECRET;
  context.after(() => {
    if (old === undefined) delete process.env.YCLOUD_WEBHOOK_SECRET;
    else process.env.YCLOUD_WEBHOOK_SECRET = old;
  });

  failStorage = true;
  assert.equal((await deliver(INBOUND_EVENT)).status, 503);
  assert.equal(scheduleRgInboxWebPush.mock.callCount(), 0);
  failStorage = false;
  assert.equal((await deliver(INBOUND_EVENT)).status, 204);
  assert.equal((await deliver(INBOUND_EVENT)).status, 204);
  assert.equal((await deliver({ ...INBOUND_EVENT, id: "evt_redelivery" })).status, 204);
  assert.equal((await deliver({ ...INBOUND_EVENT, type: "whatsapp.smb.message.echoes" })).status, 204);
  assert.equal((await deliver({
    ...INBOUND_EVENT, whatsappInboundMessage: { ...INBOUND_EVENT.whatsappInboundMessage, to: "+12025550101" }
  })).status, 204);

  assert.equal(scheduleRgInboxWebPush.mock.callCount(), 1);
  assert.equal(scheduleRgInboxWebPush.mock.calls[0].arguments[0].messageType, "text");
  assert.equal(transaction.$queryRaw.mock.callCount(), 3);
  assert.equal(transaction.yCloudInboundMessage.createMany.mock.callCount(), 3);
  assert.ok(transaction.yCloudInboundMessage.createMany.mock.calls.every(call => call.arguments[0].skipDuplicates));
});
