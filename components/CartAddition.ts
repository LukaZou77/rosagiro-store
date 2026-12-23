import type { CartSummary } from "@/lib/cart-summary";
import { addWholesalePackageQuantity, normalizeWholesaleLineQuantity } from "@/lib/wholesale-order";

export type Addition = {
  slug: string;
  owner: string;
  from: number;
  pieces: number;
  limit: number;
  price?: number | null;
  started: number;
  hadCart: boolean;
  reference?: { slug: string; skuId: string | null; code: string };
  item?: { name?: string; brand?: string; category?: string; priceCents?: number };
};

export const lifetime = 15_000;

export function additionTarget(a: Addition) {
  const next = addWholesalePackageQuantity(a.from, a.pieces, a.limit);
  return a.pieces > 0 && a.from % a.pieces === 0 && next === a.from + a.pieces ? next : 0;
}

// A navigation only transfers the intention to buy one pack. It never transfers
// an approved quote, the customer profile, or a new value for the cart.
export function readAdditions(raw: string | null, owner: string, now: number): Addition[] {
  if (!raw || owner === "guest") return [];
  try {
    const rows: unknown = JSON.parse(raw);
    if (!Array.isArray(rows)) return [];
    const restored = new Map<string, Addition>();
    for (const a of rows) {
      if (!a || a.owner !== owner || typeof a.slug !== "string" || !a.slug.trim() ||
          typeof a.hadCart !== "boolean" ||
          !Number.isSafeInteger(a.started) || a.started > now || now - a.started >= lifetime ||
          ![a.from, a.pieces, a.limit].every(n => Number.isSafeInteger(n) && normalizeWholesaleLineQuantity(n) === n) ||
          (a.price != null && !(Number.isSafeInteger(a.price) && a.price > 0)) ||
          (a.item?.name != null && typeof a.item.name !== "string") ||
          (a.reference && (typeof a.reference.slug !== "string" || typeof a.reference.code !== "string" ||
            (a.reference.skuId !== null && typeof a.reference.skuId !== "string"))) ||
          !additionTarget(a)) continue;
      restored.set(a.slug, a);
    }
    return [...restored.values()];
  } catch { return []; }
}

export function acceptsAddition(a: Addition, quote: CartSummary) {
  const line = quote.lines[0];
  const next = additionTarget(a);
  return Boolean(next && !quote.error && !quote.orderLimitNotice && quote.lines.length === 1 && line &&
    line.slug === a.slug && line.requestedQuantity === next && line.quantity === next &&
    line.active && !line.catalogConfirmationRequired && line.available && line.packageValid &&
    line.packagePieces === a.pieces && line.quantityLimit >= next &&
    line.packagePriceCents && line.packagePriceCents > 0 && Number.isSafeInteger(line.packagePriceCents));
}
