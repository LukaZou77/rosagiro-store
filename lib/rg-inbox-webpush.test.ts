import assert from "node:assert/strict";
import { createECDH, createHmac, randomBytes, type ECDH } from "node:crypto";
import { createRequire } from "node:module";
import test, { type TestContext } from "node:test";
import { generateVAPIDKeys } from "web-push";
import { scheduleRgInboxWebPush } from "./rg-inbox-webpush";
import { RG_WHATSAPP_RECIPIENT } from "./ycloud-account";
import type { YCloudInboundMessageData } from "./ycloud-webhook";

const require = createRequire(import.meta.url);
const { decrypt } = createRequire(require.resolve("web-push"))("http_ece") as {
  decrypt(ciphertext: Buffer, options: { privateKey: ECDH; authSecret: string; version: string }): Buffer;
};

const ENDPOINT = "https://fcm.googleapis.com/fcm/send/synthetic-chrome-subscription";
const SECRET = "test-only-voice-signing-key";
const VOICE: YCloudInboundMessageData = {
  eventId: "evt_test",
  providerMessageId: "msg_test",
  sender: "+12025550100",
  recipient: RG_WHATSAPP_RECIPIENT,
  messageType: "audio",
  message: {
    wamid: "wamid.test-Voice+/=",
    audio: { voice: true, link: "https://example.test/private-audio" },
    customerProfile: { name: "Synthetic customer" }
  }
};

function configure(context: TestContext) {
  const privateKey = createECDH("prime256v1");
  const authSecret = randomBytes(16).toString("base64url");
  const config = {
    ...generateVAPIDKeys(),
    subscription: { endpoint: ENDPOINT, keys: { p256dh: privateKey.generateKeys().toString("base64url"), auth: authSecret } }
  };
  for (const [name, value] of Object.entries({
    RG_VOICE_WEBPUSH_CONFIG: JSON.stringify(config),
    RG_VOICE_WAKE_SECRET: SECRET
  })) {
    const old = process.env[name];
    process.env[name] = value;
    context.after(() => {
      if (old === undefined) delete process.env[name];
      else process.env[name] = old;
    });
  }
  return { config, privateKey, authSecret };
}

function schedulePush(message = VOICE) {
  const tasks: Array<() => Promise<void>> = [];
  scheduleRgInboxWebPush(message, task => tasks.push(task));
  assert.equal(tasks.length, 1);
  return tasks[0];
}

test("encrypts and signs exactly the minimal approved wake for the Chrome subscription", async context => {
  const { config, privateKey, authSecret } = configure(context);
  const now = 1_765_432_100;
  context.mock.timers.enable({ apis: ["Date"], now: now * 1000 });
  const fetchMock = context.mock.method(globalThis, "fetch", async () => new Response(null, { status: 201 }));
  const run = schedulePush();
  assert.equal(fetchMock.mock.calls.length, 0);
  await run();
  assert.equal(fetchMock.mock.calls.length, 1);

  const [url, init] = fetchMock.mock.calls[0].arguments;
  assert.equal(url, ENDPOINT);
  assert.equal(init?.method, "POST");
  assert.equal(init?.redirect, "manual");
  assert.ok(init?.signal instanceof AbortSignal);
  const headers = new Headers(init?.headers);
  assert.equal(headers.get("content-encoding"), "aes128gcm");
  assert.equal(headers.get("urgency"), "high");
  assert.equal(headers.get("ttl"), "86400");
  const vapid = /^vapid t=([^,]+),\s*k=(.+)$/.exec(headers.get("authorization") ?? "");
  assert.ok(vapid);
  assert.equal(vapid[2], config.publicKey);
  const [, claims] = vapid[1].split(".");
  assert.deepEqual(JSON.parse(Buffer.from(claims, "base64url").toString()), {
    aud: "https://fcm.googleapis.com",
    exp: now + 43_200,
    sub: "mailto:rosagiroatacado@gmail.com"
  });

  assert.ok(init?.body instanceof Uint8Array);
  const encrypted = Buffer.from(init.body);
  assert.equal(encrypted.includes(VOICE.message.wamid as string), false);
  assert.equal(encrypted.includes(SECRET), false);
  const decrypted = decrypt(encrypted, { privateKey, authSecret, version: "aes128gcm" }).toString();
  const body = JSON.stringify({ v: 1, kind: "rg.voice.received", to: RG_WHATSAPP_RECIPIENT, wamid: VOICE.message.wamid });
  const signature = createHmac("sha256", SECRET).update(String(now)).update(".").update(body).digest("hex");
  assert.equal(decrypted, JSON.stringify({ body, signature: "t=" + now + ",s=" + signature }));
  for (const excluded of [VOICE.sender, "private-audio", "Synthetic customer", VOICE.eventId, VOICE.providerMessageId]) {
    assert.equal(decrypted.includes(excluded), false);
  }
});

test("drops other recipients, groups, system messages and malformed message identifiers", context => {
  configure(context);
  const schedule = context.mock.fn();
  for (const candidate of [
    { ...VOICE, recipient: "+12025550101" },
    { ...VOICE, messageType: "system" },
    { ...VOICE, message: { ...VOICE.message, groupId: "group_test" } },
    { ...VOICE, providerMessageId: "", message: { ...VOICE.message, wamid: "bad value" } },
    { ...VOICE, providerMessageId: "invalid\n", message: { ...VOICE.message, wamid: "wamid.with-trailing-newline\n" } }
  ]) scheduleRgInboxWebPush(candidate, schedule);
  assert.equal(schedule.mock.calls.length, 0);
});

test("wakes the inbox for text, attachments and other private messages using only the canonical identity", async context => {
  const { privateKey, authSecret } = configure(context);
  const now = 1_765_432_100;
  context.mock.timers.enable({ apis: ["Date"], now: now * 1000 });
  const fetchMock = context.mock.method(globalThis, "fetch", async () => new Response(null, { status: 201 }));
  const candidates = [
    { messageType: "text", message: { wamid: "wamid.text", text: { body: "Synthetic customer body" } } },
    { messageType: "document", message: { document: { link: "https://example.test/private-document" } } },
    { messageType: "image", message: { image: { caption: "Synthetic customer caption" } } },
    { messageType: "audio", message: { audio: { voice: false } } },
    { messageType: "audio", message: { audio: { voice: "true" } } },
    { messageType: "interactive", message: { interactive: { button_reply: { title: "Synthetic reply" } } } }
  ];
  for (const [index, candidate] of candidates.entries()) {
    const providerMessageId = "msg_" + index;
    await schedulePush({ ...VOICE, ...candidate, providerMessageId })();
    const init = fetchMock.mock.calls[index].arguments[1];
    assert.equal(new Headers(init?.headers).get("ttl"), "86400");
    const ciphertext = init?.body;
    assert.ok(ciphertext instanceof Uint8Array);
    const decrypted = decrypt(Buffer.from(ciphertext), { privateKey, authSecret, version: "aes128gcm" }).toString();
    const body = JSON.stringify({
      v: 1, kind: "rg.inbox.received", to: RG_WHATSAPP_RECIPIENT,
      wamid: candidate.message.wamid ?? "ycloud:" + providerMessageId
    });
    const signature = createHmac("sha256", SECRET).update(String(now)).update(".").update(body).digest("hex");
    assert.equal(decrypted, JSON.stringify({ body, signature: "t=" + now + ",s=" + signature }));
  }
  assert.equal(fetchMock.mock.calls.length, candidates.length);
});

test("uses the encrypted canonical YCloud identity when WhatsApp did not supply a usable wamid", async context => {
  const { privateKey, authSecret } = configure(context);
  const fetchMock = context.mock.method(globalThis, "fetch", async () => new Response(null, { status: 201 }));
  const providerOnly = { ...VOICE, message: { audio: { voice: true } } };
  await schedulePush(providerOnly)();
  await schedulePush({ ...providerOnly, message: { ...providerOnly.message, wamid: "unusable id" } })();
  const body = JSON.stringify({
    v: 1, kind: "rg.voice.received", to: RG_WHATSAPP_RECIPIENT, wamid: "ycloud:" + VOICE.providerMessageId
  });
  for (const call of fetchMock.mock.calls) {
    const ciphertext = call.arguments[1]?.body;
    assert.ok(ciphertext instanceof Uint8Array);
    const push = JSON.parse(decrypt(Buffer.from(ciphertext), { privateKey, authSecret, version: "aes128gcm" }).toString());
    assert.equal(push.body, body);
  }
  const schedule = context.mock.fn();
  scheduleRgInboxWebPush({ ...providerOnly, providerMessageId: "invalid\u0000" }, schedule);
  assert.equal(schedule.mock.calls.length, 0);
  assert.equal(fetchMock.mock.calls.length, 2);
});

test("only accepts the configured Chrome push service and matching VAPID keys", context => {
  const { config } = configure(context);
  const schedule = context.mock.fn();
  const log = context.mock.method(console, "warn", () => {});
  for (const endpoint of [
    ENDPOINT.replace("https:", "http:"),
    ENDPOINT.replace("fcm.googleapis.com", "fcm.googleapis.com.example.test"),
    ENDPOINT.replace("fcm.googleapis.com", "fcm.googleapis.com@other.example.test"),
    ENDPOINT.replace("fcm.googleapis.com", "fcm.googleapis.com:8443"),
    ENDPOINT + "#fragment",
    "https://fcm.googleapis.com/"
  ]) {
    process.env.RG_VOICE_WEBPUSH_CONFIG = JSON.stringify({
      ...config, subscription: { ...config.subscription, endpoint }
    });
    scheduleRgInboxWebPush(VOICE, schedule);
  }
  process.env.RG_VOICE_WEBPUSH_CONFIG = JSON.stringify({ ...config, privateKey: generateVAPIDKeys().privateKey });
  scheduleRgInboxWebPush(VOICE, schedule);
  assert.equal(log.mock.calls.length, 7);
  delete process.env.RG_VOICE_WEBPUSH_CONFIG;
  scheduleRgInboxWebPush(VOICE, schedule);
  assert.equal(schedule.mock.calls.length, 0);
  assert.equal(log.mock.calls.length, 7);
});

test("generates a fresh signature for a retry and keeps the same voice identity", async context => {
  const { privateKey, authSecret } = configure(context);
  const now = 1_765_432_100;
  let clock = now;
  context.mock.method(Date, "now", () => clock * 1000);
  let attempts = 0;
  const fetchMock = context.mock.method(globalThis, "fetch", async () => {
    attempts++;
    if (attempts <= 2) clock++;
    if (attempts === 1) throw new TypeError("synthetic network failure");
    return new Response(null, { status: attempts === 2 ? 429 : 201 });
  });
  await schedulePush()();
  assert.equal(fetchMock.mock.calls.length, 3);
  for (const [index, call] of fetchMock.mock.calls.entries()) {
    const body = call.arguments[1]?.body;
    assert.ok(body instanceof Uint8Array);
    const nested = JSON.parse(decrypt(Buffer.from(body), { privateKey, authSecret, version: "aes128gcm" }).toString());
    assert.equal(JSON.parse(nested.body).wamid, VOICE.message.wamid);
    const timestamp = now + index;
    const digest = createHmac("sha256", SECRET).update(String(timestamp)).update(".").update(nested.body).digest("hex");
    assert.equal(nested.signature, "t=" + timestamp + ",s=" + digest);
  }
});

test("does not retry expired subscriptions, other client errors or redirects", async context => {
  configure(context);
  const log = context.mock.method(console, "warn", () => {});
  for (const status of [302, 403, 404, 410]) {
    const fetchMock = context.mock.method(globalThis, "fetch", async () => new Response(null, { status }));
    await schedulePush()();
    assert.equal(fetchMock.mock.calls.length, 1);
    fetchMock.mock.restore();
  }
  assert.deepEqual(log.mock.calls.map(call => call.arguments[0]), [
    "The Rosa Giro Web Push request was rejected.",
    "The Rosa Giro Web Push request was rejected.",
    "The Rosa Giro browser subscription needs to be renewed.",
    "The Rosa Giro browser subscription needs to be renewed."
  ]);
});

test("contains exhausted delivery errors and scheduling failures without logging private data", async context => {
  configure(context);
  const log = context.mock.method(console, "warn", () => {});
  const fetchMock = context.mock.method(globalThis, "fetch", async () => new Response("private details", { status: 503 }));
  await schedulePush()();
  assert.equal(fetchMock.mock.calls.length, 3);
  assert.doesNotThrow(() => scheduleRgInboxWebPush(VOICE, () => { throw new Error("private details"); }));
  assert.deepEqual(log.mock.calls.map(call => call.arguments[0]), [
    "Rosa Giro Web Push could not be delivered after retries.",
    "Rosa Giro Web Push could not be scheduled."
  ]);
});
