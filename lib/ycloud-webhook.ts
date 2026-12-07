import { createHmac, timingSafeEqual } from "node:crypto";
import type { Prisma } from "@/src/generated/prisma/client";
import { RG_WHATSAPP_RECIPIENT } from "@/lib/ycloud-account";

const MAX_BODY_BYTES = 512 * 1024;
const MAX_SIGNATURE_AGE_SECONDS = 5 * 60;
const RG_WABA_ID = "1832739504293189";
const INBOUND_EVENT_TYPE = "whatsapp.inbound_message.received";

export type YCloudInboundMessageData = {
  eventId: string;
  providerMessageId: string;
  sender: string;
  recipient: string;
  messageType: string;
  message: Prisma.InputJsonObject;
};

function parseSignatureHeader(header: string, now: number) {
  let timestamp: string | undefined;
  const signatures: Buffer[] = [];

  for (const part of header.split(",")) {
    const field = part.trim();
    const time = /^t=([0-9]{1,12})$/.exec(field);
    const signature = /^s=([a-fA-F0-9]{64})$/.exec(field);
    if (time && timestamp === undefined) {
      timestamp = time[1];
    } else if (signature) {
      signatures.push(Buffer.from(signature[1], "hex"));
    } else {
      return null;
    }
  }

  if (!timestamp || signatures.length === 0 ||
    Math.abs(Math.floor(now / 1000) - Number(timestamp)) > MAX_SIGNATURE_AGE_SECONDS) {
    return null;
  }
  return { timestamp, signatures };
}

async function readRawBody(request: Request): Promise<Buffer | null> {
  const contentLength = request.headers.get("content-length");
  if (contentLength && /^[0-9]+$/.test(contentLength) && Number(contentLength) > MAX_BODY_BYTES) {
    return null;
  }
  if (!request.body) return Buffer.alloc(0);

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, size);
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        void reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
}

function isJsonObject(value: unknown): value is Prisma.InputJsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizePhone(value: unknown): string | null {
  if (typeof value !== "string" || !/^\+?[1-9][0-9]{1,14}$/.test(value)) return null;
  return value.startsWith("+") ? value : `+${value}`;
}

function isIdentifier(value: unknown, maxLength: number): value is string {
  return typeof value === "string" && value.length <= maxLength && /^[A-Za-z0-9._-]+$/.test(value);
}

function readInboundMessage(event: Prisma.InputJsonObject): YCloudInboundMessageData | null {
  if (event.type !== INBOUND_EVENT_TYPE) return null;
  const message = event.whatsappInboundMessage;
  if (!isJsonObject(message) || message.groupId !== undefined || message.type === "system") return null;

  const recipient = normalizePhone(message.to);
  if (recipient !== RG_WHATSAPP_RECIPIENT || (message.wabaId !== undefined && message.wabaId !== RG_WABA_ID)) {
    return null;
  }

  // YCloud may provide a business-scoped customer ID without a phone number.
  const sender = message.from === undefined && isIdentifier(message.fromUserId, 128)
    ? message.fromUserId
    : normalizePhone(message.from);
  if (!sender || sender === recipient || !isIdentifier(event.id, 128) ||
    !isIdentifier(message.id, 128) || !isIdentifier(message.type, 64)) {
    return null;
  }

  return { eventId: event.id, providerMessageId: message.id, sender, recipient, messageType: message.type, message };
}

export async function receiveYCloudWebhook(
  request: Request,
  secret: string | undefined,
  persistMessage: (message: YCloudInboundMessageData) => Promise<void>,
  now = Date.now()
): Promise<Response> {
  if (!secret?.trim()) return new Response(null, { status: 503 });

  const signature = parseSignatureHeader(request.headers.get("YCloud-Signature") ?? "", now);
  if (!signature) return new Response(null, { status: 401 });

  let body: Buffer | null;
  try {
    body = await readRawBody(request);
  } catch {
    return new Response(null, { status: 400 });
  }
  if (!body) return new Response(null, { status: 413 });

  const expected = createHmac("sha256", secret).update(`${signature.timestamp}.`).update(body).digest();
  if (!signature.signatures.some(candidate => timingSafeEqual(candidate, expected))) {
    return new Response(null, { status: 401 });
  }

  let event: unknown;
  try {
    event = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
  } catch {
    return new Response(null, { status: 400 });
  }
  if (!isJsonObject(event) || typeof event.type !== "string") return new Response(null, { status: 400 });

  const message = readInboundMessage(event);
  if (message) {
    try {
      await persistMessage(message);
    } catch {
      return new Response(null, { status: 503 });
    }
  }
  return new Response(null, { status: 204 });
}
