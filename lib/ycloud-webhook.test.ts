import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { RG_WHATSAPP_RECIPIENT } from "./ycloud-account";
import { receiveYCloudWebhook, type YCloudInboundMessageData } from "./ycloud-webhook";

const SECRET = "test-signing-secret";
const TIMESTAMP = 1_765_432_100;
const NOW = TIMESTAMP * 1000;
const SENDER = "+12025550100";
const INBOUND_EVENT = {
  id: "evt_example",
  type: "whatsapp.inbound_message.received",
  whatsappInboundMessage: {
    id: "msg_example",
    wamid: "wamid.example",
    wabaId: "1832739504293189",
    from: SENDER,
    to: RG_WHATSAPP_RECIPIENT,
    type: "text",
    text: { body: "Olá 👋" }
  }
};

function sign(body: string | Uint8Array, timestamp = TIMESTAMP) {
  const digest = createHmac("sha256", SECRET).update(`${timestamp}.`).update(body).digest("hex");
  return `t=${timestamp},s=${digest}`;
}

function createRequest(body: string, signature = sign(body)) {
  return new Request("https://example.test/api/webhooks/ycloud", {
    method: "POST",
    headers: { "YCloud-Signature": signature },
    body
  });
}

async function forbiddenWrite(): Promise<void> {
  assert.fail("unexpected inbox write");
}

test("verifies the exact signed bytes and stores the original message object", async () => {
  const body = JSON.stringify(INBOUND_EVENT, null, 2) + "\n";
  const saved: YCloudInboundMessageData[] = [];
  const accept = async (message: YCloudInboundMessageData) => { saved.push(message); };
  const validSignature = sign(body);

  const accepted = await receiveYCloudWebhook(createRequest(body, validSignature), SECRET, accept, NOW);
  const modified = await receiveYCloudWebhook(createRequest(JSON.stringify(INBOUND_EVENT), validSignature), SECRET, accept, NOW);

  assert.equal(accepted.status, 204);
  assert.equal(await accepted.text(), "");
  assert.equal(modified.status, 401);
  assert.deepEqual(saved, [{
    eventId: INBOUND_EVENT.id,
    providerMessageId: INBOUND_EVENT.whatsappInboundMessage.id,
    sender: SENDER,
    recipient: RG_WHATSAPP_RECIPIENT,
    messageType: "text",
    message: INBOUND_EVENT.whatsappInboundMessage
  }]);
});

test("rejects unsigned, malformed, ambiguous, stale and future signatures", async () => {
  const body = JSON.stringify(INBOUND_EVENT);
  const validSignature = sign(body);
  const signatures = ["", `t=${TIMESTAMP}`, `t=${TIMESTAMP},s=abc`, `${validSignature},extra=1`,
    `${validSignature},t=${TIMESTAMP}`, sign(body, TIMESTAMP - 301), sign(body, TIMESTAMP + 301)];

  for (const signature of signatures) {
    const response = await receiveYCloudWebhook(createRequest(body, signature), SECRET, forbiddenWrite, NOW);
    assert.equal(response.status, 401);
  }

  let stored = false;
  const multiple = `${validSignature},s=${"0".repeat(64)}`;
  const response = await receiveYCloudWebhook(createRequest(body, multiple), SECRET, async () => { stored = true; }, NOW);
  assert.equal(response.status, 204);
  assert.equal(stored, true);
});

test("acknowledges signed unrelated accounts, event types, groups and system notifications without storing", async () => {
  const changed = (change: object) => ({ ...INBOUND_EVENT, whatsappInboundMessage: { ...INBOUND_EVENT.whatsappInboundMessage, ...change } });
  const events = [
    { ...INBOUND_EVENT, type: "whatsapp.group.inbound_message.received" },
    { ...INBOUND_EVENT, type: "whatsapp.smb.message.echoes" },
    { ...INBOUND_EVENT, type: "whatsapp.smb.history" },
    changed({ groupId: "group_example" }),
    changed({ type: "system" }),
    changed({ to: "+12025550101" }),
    changed({ wabaId: "999999999999999" }),
    changed({ from: RG_WHATSAPP_RECIPIENT })
  ];
  let writes = 0;
  for (const event of events) {
    const response = await receiveYCloudWebhook(createRequest(JSON.stringify(event)), SECRET, async () => { writes++; }, NOW);
    assert.equal(response.status, 204);
  }
  assert.equal(writes, 0);
});

test("preserves attachment descriptors when the sender has a business-scoped ID and WABA is omitted", async () => {
  const message = {
    id: "msg_media",
    fromUserId: "US.123456789",
    to: RG_WHATSAPP_RECIPIENT.slice(1),
    type: "image",
    image: { id: "media_example", link: "https://attachments.example/image", mime_type: "image/jpeg" }
  };
  const saved: YCloudInboundMessageData[] = [];
  const request = createRequest(JSON.stringify({ ...INBOUND_EVENT, whatsappInboundMessage: message }));
  const response = await receiveYCloudWebhook(request, SECRET, async result => { saved.push(result); }, NOW);

  assert.equal(response.status, 204);
  assert.equal(saved[0].sender, message.fromUserId);
  assert.equal(saved[0].recipient, RG_WHATSAPP_RECIPIENT);
  assert.deepEqual(saved[0].message, message);
});

test("requires durable acceptance and lets a signed redelivery recover from a storage outage", async () => {
  const rows = new Map<string, YCloudInboundMessageData>();
  let storageUnavailable = true;
  const persist = async (message: YCloudInboundMessageData) => {
    if (storageUnavailable) throw new Error("temporary storage failure");
    if (rows.has(message.eventId) || [...rows.values()].some(row => row.providerMessageId === message.providerMessageId)) return;
    rows.set(message.eventId, message);
  };
  const deliver = (event = INBOUND_EVENT, timestamp = TIMESTAMP) => {
    const body = JSON.stringify(event);
    return receiveYCloudWebhook(createRequest(body, sign(body, timestamp)), SECRET, persist, timestamp * 1000);
  };

  assert.equal((await receiveYCloudWebhook(createRequest(JSON.stringify(INBOUND_EVENT)), undefined, persist, NOW)).status, 503);
  assert.equal((await deliver()).status, 503);
  assert.equal(rows.size, 0);
  storageUnavailable = false;
  assert.equal((await deliver(INBOUND_EVENT, TIMESTAMP + 3600)).status, 204);
  assert.equal((await deliver()).status, 204);
  assert.equal((await deliver({ ...INBOUND_EVENT, id: "evt_second_delivery" })).status, 204);
  assert.equal(rows.size, 1);
});

test("enforces the streamed size limit before parsing, independently of Content-Length", async () => {
  const chunk = new Uint8Array(256 * 1024);
  const stream = new ReadableStream({
    start(controller) {
      for (let index = 0; index < 3; index++) controller.enqueue(chunk);
      controller.close();
    }
  });
  const init: RequestInit & { duplex: "half" } = {
    method: "POST",
    headers: { "YCloud-Signature": sign("signed"), "Content-Length": "1" },
    duplex: "half",
    body: stream
  };
  const response = await receiveYCloudWebhook(new Request("https://example.test", init), SECRET, forbiddenWrite, NOW);
  assert.equal(response.status, 413);
  assert.equal((await receiveYCloudWebhook(createRequest("invalid JSON"), SECRET, forbiddenWrite, NOW)).status, 400);
});
