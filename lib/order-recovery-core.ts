import { createHash, createHmac, randomBytes } from "node:crypto";
import { normalizeBrazilWhatsapp } from "./customer-session";
import { RG_WHATSAPP_RECIPIENT } from "./ycloud-account";

export const RECOVERY_COOKIE = "rg_order_recovery";
export const RECOVERY_SECONDS = 15 * 60;
export const RECOVERY_API = "/api/pedidos/recuperar";
export const RECOVERY_PAGE_SIZE = 20;

const messagePrefix = "RosaGiro pedido: ";
const sessionPattern = /^[a-f0-9]{64}$/;
const messagePattern = /^RosaGiro pedido: ([a-f0-9]{24})$/i;

export type RecoveryOrder = {
  orderNumber: string;
  createdAt: string;
  refundLabel?: string;
};

export type RecoveryState =
  | { state: "idle" }
  | { state: "pending"; whatsappHref: string; expiresAt: string }
  | { state: "verified"; orders: RecoveryOrder[]; nextCursor: string | null };

export type RecoveryResponse = RecoveryState | { orderHref: string };

export function recoveryOrderNumber(input: unknown) {
  if (typeof input !== "string") return null;
  const value = input.trim();
  return /^[A-Za-z0-9-]{3,80}$/.test(value) ? value : null;
}

export function newRecoveryToken() {
  return randomBytes(32).toString("hex");
}

export function recoveryTokenHash(value: unknown) {
  if (typeof value !== "string" || !sessionPattern.test(value)) return null;
  return createHash("sha256").update(value).digest("hex");
}

function recoveryCode(token: string, secret: string) {
  return createHmac("sha256", secret).update("order-recovery-code:v1\n").update(token).digest("hex").slice(0, 24);
}

function codeHash(code: string) {
  return createHash("sha256").update(code.toLowerCase()).digest("hex");
}

export function expectedRecoveryProof(token: string, secret: string) {
  return codeHash(recoveryCode(token, secret));
}

export function recoveryWhatsAppHref(token: string, secret: string) {
  const message = messagePrefix + recoveryCode(token, secret);
  return "https://wa.me/" + RG_WHATSAPP_RECIPIENT.slice(1) + "?text=" + encodeURIComponent(message);
}

type ProofMessage = {
  recipient: string;
  sender: string;
  messageType: string;
  message: unknown;
};

export function readOrderRecoveryProof(inbound: ProofMessage) {
  if (inbound.recipient !== RG_WHATSAPP_RECIPIENT || inbound.messageType !== "text") return null;
  const message = inbound.message as { from?: unknown; fromUserId?: unknown; text?: { body?: unknown } };
  const body = message?.text?.body;
  if (typeof body !== "string") return null;
  const code = messagePattern.exec(body.trim())?.[1];
  if (!code) return null;

  const scopedIdOnly = message.from === undefined && message.fromUserId !== undefined;
  const sender = !scopedIdOnly && /^\+55\d{10,11}$/.test(inbound.sender) ? normalizeBrazilWhatsapp(inbound.sender) : null;
  return { whatsappDigits: sender?.whatsappDigits ?? null, codeHash: codeHash(code) };
}

export function recoveryPhoneDigits(whatsappDigits: string) {
  return [whatsappDigits, whatsappDigits.slice(2)] as const;
}

// Some Brazilian WhatsApp IDs still have the pre-migration mobile number.
// Only expand an inbound ID in an unambiguous mobile range. Never strip a 9
// from a modern sender or expand a landline, radio or unknown prefix.
const legacyMobile = /^55(1[1-9]|2[12478]|3[1-578]|4[1-9]|5[1345]|6[1-9]|7[134579]|[89][1-9])([89]\d{7})$/;

export function recoveryMobileFromLegacySender(senderDigits: string) {
  const match = legacyMobile.exec(senderDigits);
  return match ? `55${match[1]}9${match[2]}` : null;
}
