import assert from "node:assert/strict";
import { test } from "node:test";
import { productInquiry, inquiryDelivery } from "./inquiry";

const base = "https://wa.me/5511000000000";
const link = "https://rosagiro.com.br/produto/amostra";
const text = "Olá! Qual referência está disponível? " + link;
const href = base + "?text=" + encodeURIComponent(text);
const data = { rgInquiry: "Amostra", rgCode: "A-12" };

test("priced inquiry uses the current package and exact product URL", () => {
  const draft = productInquiry(href, { ...data, rgPack: "1 unidades · R$ 12,50" });
  assert.equal(draft?.base, base);
  assert.match(draft!.message, /consultar 1 embalagem de Amostra/);
  if (process.env.NEXT_PUBLIC_RG_FREIGHT_COPY === "combined-release") {
    assert.match(draft!.message, /o frete e o prazo para o meu CEP/);
    assert.doesNotMatch(draft!.message, /à parte|separadamente/);
  } else assert.match(draft!.message, /frete é à parte/);
  assert.equal(draft?.detail, "Ref. A-12 · 1 embalagem · 1 unidade · R$ 12,50");
  assert.ok(draft?.message.includes("Ref. A-12\nEmbalagem: 1 unidade · R$ 12,50"));
  assert.ok(draft?.message.endsWith(link));
});

test("consultation keeps the original question and does not invent a price", () => {
  assert.equal(productInquiry(href, data)?.message, text + "\nRef. A-12");
  assert.equal(productInquiry(href, { ...data, rgInquiry: "Amostra A-12" })?.message, text);
});

test("unrelated destinations and malformed links never open the editor", () => {
  for (const value of ["?", base, href.replace("wa.me", "example.com"), href.replace("https:", "http:")]) {
    assert.equal(productInquiry(value, data), null);
  }
});

test("WhatsApp text round-trips intact, and an oversized message is never truncated into the URL", () => {
  const msg = "São Paulo & Açúcar + 10%?\n✨";
  assert.equal(new URL(inquiryDelivery(base, msg).href).searchParams.get("text"), msg);
  assert.deepEqual(inquiryDelivery(base, msg.repeat(150)), { href: base, long: true });
});
