import assert from "node:assert/strict";
import test from "node:test";
import { normalizeBrazilWhatsapp } from "./customer-session";
import {
  expectedRecoveryProof,
  newRecoveryToken,
  readOrderRecoveryProof,
  recoveryOrderNumber,
  recoveryPhoneDigits,
  recoveryTokenHash,
  recoveryWhatsAppHref
} from "./order-recovery-core";
import { RG_WHATSAPP_RECIPIENT } from "./ycloud-account";

const secret = "local-order-recovery-test-secret";
const sender = "+5511900000000";

function outboundText(token: string) {
  return new URL(recoveryWhatsAppHref(token, secret)).searchParams.get("text")!;
}

function inbound(body: string, options: Partial<{ sender: string; recipient: string; messageType: string }> = {}) {
  return {
    sender,
    recipient: RG_WHATSAPP_RECIPIENT,
    messageType: "text",
    message: { text: { body } },
    ...options
  };
}

test("the browser secret is distinct from the WhatsApp proof and only its digest identifies the challenge", () => {
  const token = newRecoveryToken();
  const secondToken = newRecoveryToken();
  const text = outboundText(token);
  assert.match(token, /^[a-f0-9]{64}$/);
  assert.match(text, /^RosaGiro pedido: [a-f0-9]{24}$/);
  assert.ok(!text.includes(token));
  assert.equal(recoveryTokenHash(text), null);
  assert.notEqual(recoveryTokenHash(token), token);
  assert.notEqual(recoveryTokenHash(token), recoveryTokenHash(secondToken));
  assert.notEqual(outboundText(token), outboundText(secondToken));
  assert.deepEqual(readOrderRecoveryProof(inbound(text)), {
    whatsappDigits: sender.slice(1),
    codeHash: expectedRecoveryProof(token, secret)
  });
  assert.notEqual(expectedRecoveryProof(token, "another-secret"), expectedRecoveryProof(token, secret));
});

test("recovery accepts only the exact message and does not treat business-scoped IDs as phone ownership", () => {
  const text = outboundText(newRecoveryToken());
  assert.equal(readOrderRecoveryProof(inbound(text + " ok")), null);
  assert.equal(readOrderRecoveryProof(inbound(text, { recipient: "+5511900000001" })), null);
  assert.equal(readOrderRecoveryProof(inbound(text, { messageType: "image" })), null);
  assert.equal(readOrderRecoveryProof(inbound(text, { sender: "BR.opaque" }))?.whatsappDigits, null);
  assert.equal(readOrderRecoveryProof(inbound(text, { sender: "+5511900000001" }))?.whatsappDigits, "5511900000001");
});

test("the historical checkout phone formats resolve to the exact same verified WhatsApp", () => {
  const [country, national] = recoveryPhoneDigits("5511900000000");
  for (const phone of ["+55 11 90000-0000", "(11)90000-0000", "11 90000 0000", "11900000000"]) {
    assert.equal(normalizeBrazilWhatsapp(phone)?.whatsappDigits, country);
    assert.ok([country, national].includes(phone.replace(/[^0-9]/g, "")));
  }
  assert.deepEqual(recoveryPhoneDigits("551130000000"), ["551130000000", "1130000000"]);
  assert.equal(recoveryOrderNumber("RG-TEST-001"), "RG-TEST-001");
  assert.equal(recoveryOrderNumber("../pedido"), null);
});
