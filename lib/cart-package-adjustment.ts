import type { CartSummaryLine } from "./cart-summary";
import { MAX_WHOLESALE_ORDER_TOTAL_CENTS, roundUpToWholesalePackage } from "./wholesale-order";

export function packageAdjustment(line: CartSummaryLine) {
  if ((line.available && line.packageValid) || !line.active || line.catalogConfirmationRequired ||
      line.referencePath || !line.packagePieces || !line.packagePriceCents) return null;

  const quantity = roundUpToWholesalePackage(line.requestedQuantity, line.packagePieces, line.quantityLimit);
  if (!quantity || quantity === line.requestedQuantity) return null;

  const totalCents = (quantity / line.packagePieces) * line.packagePriceCents;
  if (!Number.isSafeInteger(totalCents) || totalCents <= 0 || totalCents > MAX_WHOLESALE_ORDER_TOTAL_CENTS) return null;
  return { quantity, totalCents };
}

export function matchesPackageAdjustment(before: CartSummaryLine, fresh: CartSummaryLine | undefined) {
  const proposed = packageAdjustment(before);
  return Boolean(proposed && fresh && fresh.slug === before.slug && fresh.active && fresh.available && fresh.packageValid &&
    !fresh.catalogConfirmationRequired && !fresh.referencePath && fresh.productCode === before.productCode &&
    fresh.chosenReference === before.chosenReference && fresh.requestedQuantity === proposed.quantity &&
    fresh.quantity === proposed.quantity && fresh.packagePieces === before.packagePieces &&
    fresh.packagePriceCents === before.packagePriceCents && fresh.lineTotalCents === proposed.totalCents &&
    roundUpToWholesalePackage(before.requestedQuantity, fresh.packagePieces, fresh.quantityLimit) === proposed.quantity);
}
