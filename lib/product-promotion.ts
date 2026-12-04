export type ProductPromotionFields = {
  promotionEnabled?: boolean | null;
  promotionPackagePriceCents?: number | null;
};

export function resolveProductPromotionPricing(
  promotionPackagePriceCents: number | null | undefined,
  regularPackagePriceCents: number | null
) {
  if (
    promotionPackagePriceCents == null ||
    !Number.isSafeInteger(promotionPackagePriceCents) ||
    promotionPackagePriceCents <= 0 ||
    regularPackagePriceCents == null ||
    !Number.isSafeInteger(regularPackagePriceCents) ||
    promotionPackagePriceCents >= regularPackagePriceCents
  ) return null;

  return {
    regularPackagePriceCents,
    promotionPackagePriceCents,
    discountPercent: Math.floor(((regularPackagePriceCents - promotionPackagePriceCents) * 100) / regularPackagePriceCents)
  };
}
