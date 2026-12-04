import {
  productPromotionPricing,
  productWholesalePackagePieces,
  productWholesaleRegularPackagePriceCents
} from "./product-wholesale";
import { isSourceCatalogConsultationProduct } from "./source-catalog-product";
import { MAX_WHOLESALE_ORDER_TOTAL_CENTS } from "./wholesale-order";

type AdminPromotionProduct = Parameters<typeof productPromotionPricing>[0] & {
  active: boolean;
  deletedAt: Date | null;
};

export function parsePromotionPackagePrice(raw: unknown) {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  const match = /^(\d+)(?:[,.](\d{1,2}))?$/.exec(value)
    ?? /^(\d{1,3}(?:\.\d{3})+),(\d{1,2})$/.exec(value);
  if (!match) return null;

  const cents = Number(match[1].replaceAll(".", "")) * 100 + Number((match[2] || "").padEnd(2, "0"));
  return Number.isSafeInteger(cents) && cents > 0 && cents <= MAX_WHOLESALE_ORDER_TOTAL_CENTS ? cents : null;
}

export function adminPromotionIneligibleReason(product: AdminPromotionProduct) {
  if (!product.active || product.deletedAt) return "hidden";
  if (isSourceCatalogConsultationProduct(product)) return "consultation";

  const packagePieces = productWholesalePackagePieces(product);
  const regularPrice = productWholesaleRegularPackagePriceCents(product);
  if (!packagePieces || !Number.isSafeInteger(packagePieces) || !regularPrice || !Number.isSafeInteger(regularPrice)) {
    return "package";
  }

  return null;
}

export function validateAdminPromotion(product: AdminPromotionProduct, enabled: boolean, price: unknown) {
  if (!enabled) {
    return {
      data: { promotionEnabled: false, promotionPackagePriceCents: product.promotionPackagePriceCents ?? null }
    } as const;
  }

  const reason = adminPromotionIneligibleReason(product);
  if (reason) return { error: reason } as const;

  const promotionPackagePriceCents = parsePromotionPackagePrice(price);
  if (promotionPackagePriceCents === null) return { error: "invalidPrice" } as const;

  const data = { promotionEnabled: true, promotionPackagePriceCents };
  if (!productPromotionPricing({ ...product, ...data })) return { error: "notDiscounted" } as const;
  return { data } as const;
}

export type PromotionSaveState = {
  status: "saved" | "paused" | "stale" | "unavailable" | "failed" | NonNullable<ReturnType<typeof validateAdminPromotion>["error"]>;
  updatedAt?: string;
  promotionPackagePriceCents?: number | null;
};

type PromotionListOptions = {
  query: string;
  selected: boolean;
  page: number;
};

export function adminPromotionListHref({ query, selected, page }: PromotionListOptions, paused = false) {
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  if (selected) params.set("filter", "selected");
  if (page > 1) params.set("page", String(page));
  if (paused) params.set("saved", "paused");
  const search = params.toString();
  return search ? `/admin/ofertas?${search}` : "/admin/ofertas";
}
