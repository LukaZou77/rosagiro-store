import { requiresCatalogConfirmation } from "@/lib/catalog-review";
import { INVENTORY_MANAGEMENT_ENABLED } from "./inventory-policy";
import { MAX_WHOLESALE_LINE_QUANTITY } from "./wholesale-order";
import {
  formatPlainBrl,
  formatWholesalePackage,
  parseDecimalCents,
  parseStandardWholesaleDescription,
  wholesalePackageConsultText
} from "@/lib/product-price-adjustment";
import { resolveProductPromotionPricing, type ProductPromotionFields } from "@/lib/product-promotion";
import {
  isSourceCatalogConsultationProduct,
  isProductStockConsultationRequired,
  sourceCatalogPackageText,
  sourceCatalogPriceLabel,
  sourceCatalogVerifiedSaleUnit,
  type SourceCatalogMarker
} from "@/lib/source-catalog-product";
import { wholesaleReferenceUnitPriceCents } from "@/lib/wholesale-order";

export type WholesaleProductDetails = {
  baseBoxPieces?: number | null;
  suggestedQuantity?: number | null;
  kitRecommendation?: string | null;
  wholesalePackage?: string | null;
  validityNote?: string | null;
  purchaseNote?: string | null;
};

type WholesalePackageInput = Pick<WholesaleProductDetails, "baseBoxPieces" | "wholesalePackage"> & SourceCatalogMarker & {
  descriptionPt?: string | null;
};

type WholesalePackagePriceInput = WholesalePackageInput & ProductPromotionFields & {
  priceCents: number;
  baseBoxPriceCents?: number | null;
};

type WholesaleStockInput = SourceCatalogMarker & {
  inventory?: { quantity: number } | null;
  skus?: Array<{ quantity: number; active: boolean }>;
};

export type ProductWholesaleLine = {
  key: keyof WholesaleProductDetails;
  label: string;
  value: string;
  fallback: boolean;
};

function clean(value: string | null | undefined) {
  return value?.trim() || "";
}

function customerWholesalePackageText(value: string) {
  return value
    .replace(/^Caixa\s+fechada/i, "Embalagem fechada")
    .replace(/^Caixa\s+com/i, "Embalagem fechada com");
}

export function productWholesalePackagePieces(product: WholesalePackageInput) {
  const storedPieces = Math.floor(Number(product.baseBoxPieces) || 0);
  if (storedPieces > 0) return storedPieces;

  const parsedDescription = parseStandardWholesaleDescription(product.descriptionPt || "");
  if (parsedDescription.boxPieces) return parsedDescription.boxPieces;

  const packageText = clean(product.wholesalePackage);
  const packageMatch = packageText.match(/(?:caixa|embalagem)[^\d]{0,24}(\d+)\s*(?:unidades?|un\.?|p[çc]s?)/i);
  return packageMatch ? Math.max(1, Number(packageMatch[1])) : null;
}

export function productWholesalePackageLabel(product: WholesalePackageInput) {
  if (isSourceCatalogConsultationProduct(product)) {
    const sourcePackage = sourceCatalogPackageText(product.wholesalePackage);
    return sourcePackage || "Embalagem sob consulta";
  }
  const pieces = productWholesalePackagePieces(product);
  return pieces
    ? `Embalagem fechada com ${pieces} ${pieces === 1 ? "unidade" : "unidades"}`
    : "Embalagem fechada sob consulta";
}

export function productWholesaleRegularPackagePriceCents(product: WholesalePackagePriceInput) {
  if (isSourceCatalogConsultationProduct(product)) {
    const verifiedSourcePrice = Math.floor(Number(product.baseBoxPriceCents) || 0);
    return verifiedSourcePrice > 0 ? verifiedSourcePrice : null;
  }

  const pieces = productWholesalePackagePieces(product);
  if (!pieces) return null;

  const legacyPricing = parseStandardWholesaleDescription(product.descriptionPt || "");
  if (legacyPricing.boxPriceCents && legacyPricing.boxPieces === pieces) {
    return legacyPricing.boxPriceCents;
  }

  const currentPackagePriceMatch = clean(product.wholesalePackage).match(/R\$\s*([0-9.]+(?:,[0-9]{1,2})?)/i);
  const currentPackagePrice = currentPackagePriceMatch ? parseDecimalCents(currentPackagePriceMatch[1]) : 0;
  if (currentPackagePrice > 0) return currentPackagePrice;

  const storedPrice = Math.floor(Number(product.baseBoxPriceCents) || 0);
  if (storedPrice > 0) return storedPrice;

  return Math.max(0, Math.floor(Number(product.priceCents) || 0)) * pieces;
}

export function productPromotionPricing(product: WholesalePackagePriceInput) {
  if (product.promotionEnabled !== true || isSourceCatalogConsultationProduct(product)) return null;

  const pieces = productWholesalePackagePieces(product);
  if (!pieces || !Number.isSafeInteger(pieces)) return null;

  return resolveProductPromotionPricing(
    product.promotionPackagePriceCents,
    productWholesaleRegularPackagePriceCents(product)
  );
}

export function productWholesalePackagePriceCents(product: WholesalePackagePriceInput) {
  return productPromotionPricing(product)?.promotionPackagePriceCents ?? productWholesaleRegularPackagePriceCents(product);
}

// AL7006 has a printed unit price and a separate, slightly lower display total.
export function catalogUnitPrice(product: { slug?: string; priceCents: number }, total: number, pieces: number) {
  if (product.slug === "alleva-serum-facial-blend-de-vitaminas-10-em-1-al7006" &&
      total === 16300 && pieces === 24 && product.priceCents === 680) return product.priceCents;
  return wholesaleReferenceUnitPriceCents(total, pieces);
}

export function productCardPricing(product: WholesalePackagePriceInput) {
  const packagePieces = productWholesalePackagePieces(product);
  const packagePriceCents = productWholesalePackagePriceCents(product);
  const displayedPackage = !isProductStockConsultationRequired(product) && packagePieces && packagePriceCents
    ? { pieces: packagePieces, priceCents: packagePriceCents }
    : null;
  const displayPriceCents = displayedPackage
    ? catalogUnitPrice(product, displayedPackage.priceCents, displayedPackage.pieces)
    : product.priceCents;
  const hasVerifiedUnitPrice = !isSourceCatalogConsultationProduct(product)
    || sourceCatalogVerifiedSaleUnit(product.wholesalePackage) === "unidade";
  return {
    package: displayedPackage,
    displayPriceCents,
    unitPriceCents: hasVerifiedUnitPrice && !requiresCatalogConfirmation(product) ? displayPriceCents : null
  };
}

export function productCardDisplayUnitPriceCents(product: WholesalePackagePriceInput) {
  return productCardPricing(product).unitPriceCents;
}

export function productWholesaleLineTotalCents(product: WholesalePackagePriceInput, quantity: number) {
  const pieces = productWholesalePackagePieces(product);
  const packagePriceCents = productWholesalePackagePriceCents(product);
  if (requiresCatalogConfirmation(product)) return 0;
  const normalizedQuantity = Math.max(0, Math.floor(Number(quantity) || 0));
  if (!pieces || !packagePriceCents || normalizedQuantity % pieces !== 0) return 0;
  return packagePriceCents * (normalizedQuantity / pieces);
}

export function productWholesaleStockQuantity(product: WholesaleStockInput) {
  if (isSourceCatalogConsultationProduct(product)) return 0;
  if (product.inventory) return Math.max(0, product.inventory.quantity);

  return (product.skus || []).reduce(
    (total, sku) => (sku.active ? total + Math.max(0, sku.quantity) : total),
    0
  );
}

// This is an ordering limit, not a claim about physical inventory.
export function productWholesaleOrderQuantityLimit(
  product: WholesaleStockInput,
  inventoryManaged: boolean = INVENTORY_MANAGEMENT_ENABLED
) {
  if (requiresCatalogConfirmation(product)) return 0;
  return inventoryManaged ? productWholesaleStockQuantity(product) : MAX_WHOLESALE_LINE_QUANTITY;
}

export function wholesalePackageFromLegacyDescription(description: string) {
  const parsed = parseStandardWholesaleDescription(description);
  if (!parsed.matched) return null;
  if (parsed.whatsappBox || !parsed.boxPriceCents || !parsed.boxPieces) {
    return wholesalePackageConsultText;
  }
  return formatWholesalePackage(parsed.boxPriceCents, parsed.boxPieces);
}

export function productCommercialSummary(product: {
  priceCents: number;
  baseBoxPieces?: number | null;
  wholesalePackage?: string | null;
  descriptionPt: string;
  stockStatus?: string | null;
}) {
  const legacyPackage = wholesalePackageFromLegacyDescription(product.descriptionPt);
  const packageText = customerWholesalePackageText(
    legacyPackage || clean(product.wholesalePackage) || wholesalePackageConsultText
  );
  const priceLabel = isSourceCatalogConsultationProduct(product)
    ? sourceCatalogPriceLabel(product.wholesalePackage)
    : "Preço unitário no atacado";
  return `${priceLabel}: R$ ${formatPlainBrl(product.priceCents)}. ${packageText}`;
}

export function productEditorialDescription(description: string) {
  return parseStandardWholesaleDescription(description).matched ? "" : description.trim();
}

export function productWholesaleLines(product: WholesaleProductDetails): ProductWholesaleLine[] {
  return [
    {
      key: "wholesalePackage",
      label: "Condição de atacado",
      value: clean(product.wholesalePackage)
        ? customerWholesalePackageText(clean(product.wholesalePackage))
        : "Sob consulta",
      fallback: !clean(product.wholesalePackage)
    },
    {
      key: "validityNote",
      label: "Validade/lote",
      value: clean(product.validityNote) || "Confirmar no atendimento",
      fallback: !clean(product.validityNote)
    },
    {
      key: "purchaseNote",
      label: "Observação",
      value: clean(product.purchaseNote) || "Confirme estoque antes de fechar volume",
      fallback: !clean(product.purchaseNote)
    }
  ];
}

export function productWholesaleWhatsAppLines(product: WholesaleProductDetails) {
  return productWholesaleLines(product)
    .filter((line) => !line.fallback && line.key !== "purchaseNote")
    .map((line) => `${line.label}: ${line.value}`);
}
