import assert from "node:assert/strict";
import test from "node:test";
import { buildCartWhatsAppHref, buildGeneralWhatsAppHref, buildProductWhatsAppHref } from "./whatsapp";

test("uses the canonical wholesale minimum in general WhatsApp messages", () => {
  const href = buildGeneralWhatsAppHref("home atacado", "5511970792390");
  const message = new URL(href).searchParams.get("text") || "";

  assert.match(message, /Pedido mínimo para atacado: R\$\s*500,00\./i);
  assert.doesNotMatch(message, /R\$\s*300(?:,00)?/i);
});

test("the LR91198 sales pack is one kit in cart messages, with no effect on other references", () => {
  const kit = { slug: "cosmetic-set-maleta-sereia-love-rain-lr91198", quantity: 1, packagePieces: 1,
    product: { name: "LR91198", priceCents: 25800, brand: { name: "Love Rain" } } };
  const url = buildCartWhatsAppHref([kit, { ...kit, quantity: 2 },
    { ...kit, slug: "other", quantity: 12, packagePieces: 12 }], 387000);
  const text = new URL(url).searchParams.get("text")!;
  assert.match(text, /1 embalagem fechada \(1 kit\)/);
  assert.match(text, /2 embalagens fechadas \(2 kits\)/);
  assert.match(text, /1 embalagem fechada \(12 unidades\)/);
});

test("describes wholesale cart lines as complete packages instead of retail units", () => {
  const href = buildCartWhatsAppHref(
    [
      {
        quantity: 36,
        packagePieces: 36,
        lineTotalCents: 32850,
        product: {
          name: "Iluminador Ruby Rose HB-M701",
          priceCents: 913,
          brand: { name: "Ruby Rose" }
        }
      }
    ],
    32850,
    "5511970792390"
  );
  const message = new URL(href).searchParams.get("text") || "";

  assert.match(message, /1 embalagem fechada \(36 unidades\)/i);
  assert.doesNotMatch(message, /- 36x/i);
  assert.match(message, /R\$\s*500,00/i);
  assert.match(message, /R\$\s*328,50/i);
  assert.doesNotMatch(message, /R\$\s*328,68/i);
});

test("source inquiry distinguishes price per package from whole-box quote without claiming stock", () => {
  const href = buildProductWhatsAppHref({
    slug: "lencos-pacote", name: "Lenços", brand: { name: "Marca" },
    priceCents: 400, stockStatus: "Sob consulta", inventory: { quantity: 999 },
    wholesalePackage: "Unidade de venda: pacote. Caixa: 24 pacotes; preço da caixa: R$ 96,00.",
    volume: "24 lenços por pacote"
  }, "5511970792390");
  const message = new URL(href).searchParams.get("text") || "";
  assert.match(message, /Preço por pacote: R\$\s*4,00/);
  assert.match(message, /preço da caixa: R\$\s*96,00/);
  assert.match(message, /Embalagem ou preço sob consulta|Disponibilidade: disponível para pedido/);
  assert.doesNotMatch(message, /Disponibilidade: em estoque|Volume:/);
  assert.equal(new URL(href).pathname, "/5511970792390");
});

test("product inquiry uses the package price and its rounded unit reference", () => {
  const href = buildProductWhatsAppHref({
    slug: "produto-legado",
    name: "Produto legado",
    brand: { name: "Marca" },
    priceCents: 945,
    inventory: { quantity: 35 },
    baseBoxPieces: 36,
    descriptionPt: "Preço unitário: 9,45; Embalagem para atacado: 328,50c/36pçs.",
    wholesalePackage: "Embalagem fechada com 36 unidades: R$ 340,20."
  });
  const message = new URL(href).searchParams.get("text") || "";
  assert.match(message, /Preço unitário aproximado: R\$\s*9,13/);
  assert.match(message, /Embalagem fechada com 36 unidades por R\$\s*328,50/);
  assert.match(message, /Embalagem ou preço sob consulta|Disponibilidade: disponível para pedido/);
  assert.doesNotMatch(message, /R\$\s*340,20|R\$\s*9,45/);
});

test("hides internal brand labels in product, cart and inquiry text while preserving legacy links", () => {
  const slug = "marca-nao-informada-sombra-100";
  const product = {
    slug, name: "Marca não informada Sombra 100", brand: { name: "Marca não informada" },
    priceCents: 945, wholesalePackage: "Embalagem fechada com 36 unidades: R$ 340,20."
  };
  const message = (href: string) => new URL(href).searchParams.get("text") || "";
  const single = message(buildProductWhatsAppHref(product));
  assert.match(single, /Produto: Sombra 100\n/);
  assert.ok(single.includes("/produto/" + slug));
  assert.doesNotMatch(single, /marca n[aã]o informada|^Marca:/im);
  const cart = message(buildCartWhatsAppHref([{ product, quantity: 36, packagePieces: 36 }], 34020,
    undefined, [{ name: product.name, slug, catalogConfirmationRequired: true }]));
  assert.doesNotMatch(cart, /marca n[aã]o informada|\(\)/i);
  assert.ok(cart.includes("Sombra 100 ="));
  assert.ok(cart.includes("/produto/" + slug));
  const confirmed = { ...product, brand: { name: "Sweet" } };
  assert.match(message(buildProductWhatsAppHref(confirmed)), /Produto: Sombra 100\nMarca: Sweet\n/);
  assert.match(message(buildCartWhatsAppHref([{ product: confirmed, quantity: 36 }], 34020)), /Sombra 100 \(Sweet\)/);
});
