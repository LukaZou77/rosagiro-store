import { productDisplayName, shouldDisplayProductBrand } from "@/lib/display-text";
import { requiresCatalogConfirmation } from "@/lib/catalog-review";
import { INVENTORY_MANAGEMENT_ENABLED } from "./inventory-policy";
import { isKitDisplay, isSingleFiveLot, referenceQuantityUnit, cartContentsLabel } from "./store-sales-lot";
import { money } from "@/lib/money";
import {
  productWholesalePackagePieces,
  productWholesalePackagePriceCents,
  productWholesaleOrderQuantityLimit,
  productWholesaleWhatsAppLines,
  type WholesaleProductDetails
} from "@/lib/product-wholesale";
import { siteConfig, siteUrl } from "@/lib/site-config";
import { isProductStockConsultationRequired, isSourceCatalogConsultationProduct, sourceCatalogPriceLabel } from "@/lib/source-catalog-product";
import { wholesaleReferenceUnitPriceCents } from "@/lib/wholesale-order";

type ProductContact = {
  slug: string;
  name: string;
  priceCents: number;
  baseBoxPriceCents?: number | null;
  descriptionPt?: string | null;
  stockStatus?: string;
  volume?: string;
  brand: { name: string };
  inventory?: { quantity: number } | null;
  skus?: Array<{ quantity: number; active: boolean }>;
} & WholesaleProductDetails;

type CartContactItem = {
  slug?: string;
  quantity: number;
  packagePieces?: number | null;
  lineTotalCents?: number | null;
  product: {
    name: string;
    priceCents: number;
    brand: { name: string };
  };
};

export function cleanWhatsAppPhone(phone?: string | null) {
  const digits = (phone || "").replace(/\D/g, "");
  if (digits.length >= 10) return digits.startsWith("55") ? digits : `55${digits}`;
  return siteConfig.whatsapp.phone;
}

export function buildWhatsAppBaseHref(phone?: string | null) {
  return `https://wa.me/${cleanWhatsAppPhone(phone)}`;
}

function buildHref(message: string, phone?: string | null) {
  return `${buildWhatsAppBaseHref(phone)}?text=${encodeURIComponent(message)}`;
}

function stockAvailabilityLabel(quantity: number | null) {
  if (quantity === null) return "";
  return quantity > 0 ? "Disponibilidade: em estoque" : "Disponibilidade: sob consulta";
}

function sourceLine(source: string) {
  const normalizedSource = source.trim();
  if (!normalizedSource || normalizedSource === "loja") return "Estou vindo pelo site da RosaGiro.";
  if (normalizedSource === "navegacao principal") return "Estou vindo pelo menu principal do site.";
  if (normalizedSource === "home atacado") return "Estou vindo pela página inicial.";
  if (normalizedSource === "destaques") return "Estou vindo pela página de destaques.";
  if (normalizedSource === "checkout sem itens") return "Estou no checkout e ainda quero montar minha lista.";
  if (normalizedSource.startsWith("guia ")) return `Estou vindo pelo guia: ${normalizedSource.replace(/^guia\s+/i, "")}.`;
  return `Estou vindo pelo site da RosaGiro: ${normalizedSource}.`;
}

function minimumOrderLine() {
  return `Pedido mínimo para atacado: ${money(siteConfig.wholesale.minimumOrderCents)}.`;
}

export function buildGeneralWhatsAppHref(source = "loja", phone?: string | null) {
  return buildHref(
    [
      siteConfig.whatsapp.messages.generalGreeting,
      sourceLine(source),
      "Quero comprar para revenda ou reposição.",
      minimumOrderLine(),
      "Minha cidade/UF: ",
      siteConfig.whatsapp.messages.generalQuestion
    ].join("\n"),
    phone
  );
}

export function buildCatalogWhatsAppHref(categoryLabel: string, productCount: number, phone?: string | null) {
  return buildHref(
    [
      "Oi, tudo bem? Estou vendo o catálogo da RosaGiro e gostaria de montar um pedido no atacado.",
      `Categoria: ${categoryLabel}.`,
      productCount > 0 ? `Vi ${productCount} produtos nessa vitrine.` : "",
      minimumOrderLine(),
      "Minha cidade/UF: ",
      "Pode me ajudar a conferir estoque e a melhor forma de entrega ou retirada?"
    ]
      .filter(Boolean)
      .join("\n"),
    phone
  );
}

export function buildProductWhatsAppHref(product: ProductContact, phone?: string | null) {
  const name = productDisplayName(product.name, product.brand.name);
  if (requiresCatalogConfirmation(product)) {
    return buildHref([
      `Oi! Vocês têm ${name} em estoque?`,
      "Podem confirmar o preço e quantas unidades vêm na embalagem?",
      siteUrl(`/produto/${product.slug}`)
    ].join("\n"), phone);
  }
  const consultationOnly = isProductStockConsultationRequired(product);
  const packagePieces = consultationOnly ? null : productWholesalePackagePieces(product);
  const packagePriceCents = packagePieces ? productWholesalePackagePriceCents(product) : null;
  const stockQuantity = product.inventory || product.skus
    ? productWholesaleOrderQuantityLimit(product)
    : null;
  const quantity = consultationOnly || (stockQuantity !== null && packagePieces && stockQuantity < packagePieces)
    ? 0
    : stockQuantity;
  const priceLabel = isKitDisplay(product.slug, packagePieces) ? "Preço por kit" : isSourceCatalogConsultationProduct(product) ? sourceCatalogPriceLabel(product.wholesalePackage) : siteConfig.productConversion.priceLabel;
  const displayedUnitPrice = packagePieces && packagePriceCents
    ? wholesaleReferenceUnitPriceCents(packagePriceCents, packagePieces)
    : product.priceCents;
  const wholesaleLines = productWholesaleWhatsAppLines(packagePieces && packagePriceCents ? {
    ...product,
    wholesalePackage: `${isSingleFiveLot(product.slug, packagePieces, packagePriceCents) ? "Lote da RosaGiro" : "Embalagem fechada"} com ${packagePieces} ${isKitDisplay(product.slug, packagePieces) ? "kits" : packagePieces === 1 ? "unidade" : "unidades"} por ${money(packagePriceCents)}.`
  } : product);
  return buildHref(
    [
      siteConfig.whatsapp.messages.productGreeting,
      `Produto: ${name}`,
      shouldDisplayProductBrand(product.brand.name) ? `Marca: ${product.brand.name}` : "",
      `${priceLabel}: ${money(displayedUnitPrice)}`,
      product.volume ? `${isSourceCatalogConsultationProduct(product) ? "Especificações" : "Volume"}: ${product.volume}` : "",
      INVENTORY_MANAGEMENT_ENABLED
        ? stockAvailabilityLabel(quantity)
        : packagePieces && packagePriceCents ? "Disponibilidade: disponível para pedido" : "Embalagem ou preço sob consulta",
      ...wholesaleLines,
      `Link: ${siteUrl(`/produto/${product.slug}`)}`,
      minimumOrderLine(),
      "Minha cidade/UF: ",
      "Tenho interesse para revenda ou reposição.",
      siteConfig.whatsapp.messages.productQuestion
    ]
      .filter(Boolean)
      .join("\n"),
    phone
  );
}

export function buildCartWhatsAppHref(
  items: CartContactItem[],
  subtotalCents: number,
  phone?: string | null,
  summaryLines: { name: string; slug: string; catalogConfirmationRequired?: boolean; referenceUnit?: "lote" | "caixa" }[] = []
) {
  const inquiries = summaryLines
    .filter((line) => line.catalogConfirmationRequired)
    .map((line) => `- ${productDisplayName(line.name)} ${siteUrl(`/produto/${line.slug}`)}`);
  const question = "Podem confirmar o estoque, o preço e a quantidade por embalagem destes produtos?";
  if (!items.length) {
    return inquiries.length
      ? buildHref([`Oi! ${question}`, ...inquiries].join("\n"), phone)
      : buildGeneralWhatsAppHref("carrinho vazio", phone);
  }

  const missingCents = Math.max(siteConfig.wholesale.minimumOrderCents - subtotalCents, 0);
  const lines = items.map((item) => {
    const packagePieces = Math.floor(Number(item.packagePieces) || 0);
    const packageCount = packagePieces > 0 ? Math.floor(item.quantity / packagePieces) : 0;
    const lot = summaryLines.some(line => line.slug === item.slug && line.referenceUnit === "lote");
    const quantityLabel = lot && packageCount > 0
      ? `${packageCount} ${packageCount === 1 ? "lote" : "lotes"} (${item.quantity} ${referenceQuantityUnit(item.slug ?? "")})`
      : packageCount > 0
      ? `${packageCount} ${packageCount === 1 ? "embalagem fechada" : "embalagens fechadas"} (${cartContentsLabel(item.slug, item.quantity, packagePieces)})`
      : `${item.quantity} unidades`;

    const lineTotalCents = Math.max(0, Math.floor(Number(item.lineTotalCents) || 0)) || item.product.priceCents * item.quantity;
    const name = productDisplayName(item.product.name, item.product.brand.name);
    const brand = shouldDisplayProductBrand(item.product.brand.name) ? ` (${item.product.brand.name})` : "";
    return `- ${quantityLabel}: ${name}${brand} = ${money(lineTotalCents)}`;
  });

  return buildHref(
    [
      siteConfig.whatsapp.messages.cartGreeting,
      ...lines,
      `Subtotal da lista: ${money(subtotalCents)}`,
      minimumOrderLine(),
      missingCents > 0 ? `Ainda faltam ${money(missingCents)} para fechar o pedido mínimo.` : "A lista já passa do pedido mínimo.",
      "Minha cidade/UF: ",
      "Compra para revenda ou reposição.",
      siteConfig.whatsapp.messages.cartQuestion,
      ...(inquiries.length ? ["", "Fora do subtotal:", question, ...inquiries] : [])
    ].join("\n"),
    phone
  );
}

export function buildTransferWhatsAppHref(orderNumber: string, phone?: string | null) {
  return buildHref(
    `Oi! Quero finalizar o pedido ${orderNumber} da RosaGiro. Podem confirmar o estoque e o frete e me passar os dados para a transferência bancária?`,
    phone
  );
}

export function buildOrderPaymentWhatsAppHref(
  orderNumber: string,
  totalCents: number,
  phone?: string | null,
  intent: "proof" | "pix_details" | "payment_review" = "proof"
) {
  const paymentMessages = {
    proof: ["Vou enviar o comprovante do Pix por aqui.", "Pode conferir para mim, por favor?"],
    pix_details: ["Podem confirmar o estoque e me enviar os dados para pagar via Pix?"],
    payment_review: ["Podem verificar se houve cobrança neste pedido antes de eu tentar pagar novamente?"]
  };
  return buildHref(
    [
      "Oi, tudo bem? Fiz um pedido no site da RosaGiro e gostaria de confirmar o pagamento.",
      `Pedido: ${orderNumber}`,
      `Total: ${money(totalCents)}`,
      ...paymentMessages[intent]
    ].join("\n"),
    phone
  );
}
