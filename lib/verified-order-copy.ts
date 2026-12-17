import { productDisplayName } from "./display-text";
import data from "./verified-order-copy.json";
import { matchedPack } from "./reviewed-search-metadata";
import type { CatalogProduct } from "./catalog";

const verified = new Map(Object.entries(data));

// Strip a superseded supplier notice only on the exact, sellable pack that
// was reviewed. A changed price, variant, image or description needs a new check.
export function verifiedOrderCopy(product: CatalogProduct, text: string, orderable: boolean) {
  const pack = orderable && matchedPack(product);
  if (pack) return pack.pt;
  const v = verified.get(product.slug);
  if (!v || !orderable || !product.active || product.promotionEnabled ||
      product.mpn !== v.mpn || product.image !== v.image || product.stockStatus !== v.stock ||
      product.baseBoxPieces !== v.qty || product.baseBoxPriceCents !== v.total ||
      product.descriptionPt !== v.before || text !== v.before ||
      productDisplayName(v.name, product.brand.name) !== productDisplayName(product.name, product.brand.name)) return text;
  return product.skus.some(s => s.active) ? text : v.pt;
}
