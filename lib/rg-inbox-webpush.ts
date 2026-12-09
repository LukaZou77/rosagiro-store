import { createECDH, createHmac } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { generateRequestDetails } from "web-push";
import { RG_WHATSAPP_RECIPIENT } from "@/lib/ycloud-account";
import type { YCloudInboundMessageData } from "@/lib/ycloud-webhook";

const CHROME_PUSH_ORIGIN = "https://fcm.googleapis.com";
const VAPID_SUBJECT = "mailto:rosagiroatacado@gmail.com";
// The desktop relay accepts signed wakes for this TTL plus clock skew.
const PUSH_TTL_SECONDS = 86_400;
const PUSH_TIMEOUT_MS = 2_000;
const PUSH_RETRY_DELAYS_MS = [0, 250, 750];
const WHATSAPP_ID = /^wamid\.[A-Za-z0-9._+/=-]{1,512}$/;
const PROVIDER_ID = /^[A-Za-z0-9._-]{1,128}$/;

type PushConfig = {
  subscription: { endpoint: string; keys: { auth: string; p256dh: string } };
  publicKey: string;
  privateKey: string;
};

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function isKey(value: unknown, size: number): value is string {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) return false;
  const decoded = Buffer.from(value, "base64url");
  return decoded.length === size && decoded.toString("base64url") === value;
}

function readPushConfig(raw: string): PushConfig | null {
  try {
    if (raw.length > 8_192) return null;
    const config: unknown = JSON.parse(raw);
    if (!isObject(config) || !isObject(config.subscription)) return null;
    const { subscription, publicKey, privateKey } = config;
    const { endpoint, keys } = subscription;
    if (typeof endpoint !== "string" || endpoint.length > 2_048 ||
      !endpoint.startsWith(CHROME_PUSH_ORIGIN + "/")) return null;
    const url = new URL(endpoint);
    if (url.href !== endpoint || url.origin !== CHROME_PUSH_ORIGIN ||
      url.pathname === "/" || url.hash || url.search) return null;
    if (!isObject(keys) || !isKey(keys.auth, 16) || !isKey(keys.p256dh, 65) ||
      !isKey(publicKey, 65) || !isKey(privateKey, 32)) return null;
    const keyPair = createECDH("prime256v1");
    keyPair.setPrivateKey(Buffer.from(privateKey, "base64url"));
    if (keyPair.getPublicKey().toString("base64url") !== publicKey) return null;
    return { subscription: { endpoint, keys: { auth: keys.auth, p256dh: keys.p256dh } }, publicKey, privateKey };
  } catch {
    return null;
  }
}

async function sendInboxPush(config: PushConfig, secret: string, body: string): Promise<void> {
  const { subscription, publicKey, privateKey } = config;
  for (const pause of PUSH_RETRY_DELAYS_MS) {
    if (pause) await delay(pause);
    const timestamp = Math.floor(Date.now() / 1000);
    const digest = createHmac("sha256", secret).update(String(timestamp)).update(".").update(body).digest("hex");
    const payload = JSON.stringify({ body, signature: "t=" + timestamp + ",s=" + digest });

    let request: ReturnType<typeof generateRequestDetails> & { body: Buffer };
    try {
      request = generateRequestDetails(subscription, payload, {
        vapidDetails: { subject: VAPID_SUBJECT, publicKey, privateKey },
        contentEncoding: "aes128gcm",
        urgency: "high",
        TTL: PUSH_TTL_SECONDS
      });
    } catch {
      console.warn("Rosa Giro Web Push encryption failed.");
      return;
    }

    let response: Response;
    try {
      response = await fetch(subscription.endpoint, {
        method: "POST",
        headers: request.headers,
        body: new Uint8Array(request.body),
        redirect: "manual",
        signal: AbortSignal.timeout(PUSH_TIMEOUT_MS)
      });
    } catch {
      continue;
    }
    void response.body?.cancel().catch(() => undefined);
    if (response.ok) return;
    if ([404, 410].includes(response.status)) {
      console.warn("The Rosa Giro browser subscription needs to be renewed.");
      return;
    }
    if (![408, 429].includes(response.status) && (response.status < 500 || response.status > 599)) {
      console.warn("The Rosa Giro Web Push request was rejected.");
      return;
    }
  }
  console.warn("Rosa Giro Web Push could not be delivered after retries.");
}

export function scheduleRgInboxWebPush(
  { recipient, messageType, message, providerMessageId }: YCloudInboundMessageData,
  schedule: (task: () => Promise<void>) => void
): void {
  if (recipient !== RG_WHATSAPP_RECIPIENT || messageType === "system" || "groupId" in message) return;
  const { wamid, audio } = message;
  const isVoice = messageType === "audio" && isObject(audio) && "voice" in audio && audio.voice === true;

  // Use the same identity as the desktop's authenticated inbox reader.
  let messageId: string;
  if (typeof wamid === "string" && wamid.trim() === wamid && WHATSAPP_ID.test(wamid)) {
    messageId = wamid;
  } else if (typeof providerMessageId === "string" && providerMessageId.trim() === providerMessageId &&
    PROVIDER_ID.test(providerMessageId)) {
    messageId = "ycloud:" + providerMessageId;
  } else {
    return;
  }

  const raw = process.env.RG_VOICE_WEBPUSH_CONFIG;
  const secret = process.env.RG_VOICE_WAKE_SECRET;
  if (!raw || !secret) return;
  const config = readPushConfig(raw);
  if (!config || secret.trim() !== secret || !/^[!-~]{16,256}$/.test(secret)) {
    console.warn("The Rosa Giro Web Push configuration is invalid.");
    return;
  }
  const kind = isVoice ? "rg.voice.received" : "rg.inbox.received";
  const body = JSON.stringify({ v: 1, kind, to: RG_WHATSAPP_RECIPIENT, wamid: messageId });
  try {
    schedule(() => sendInboxPush(config, secret, body));
  } catch {
    console.warn("Rosa Giro Web Push could not be scheduled.");
  }
}
