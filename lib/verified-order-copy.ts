import { requiresCatalogConfirmation } from "./catalog-review";
import { productDisplayName } from "./display-text";
import data from "./verified-order-copy.json";
import detailCopy from "./verified-detail-copy.json";
import { matchedPack } from "./reviewed-search-metadata";
import type { CatalogProduct } from "./catalog";

const verified = new Map(Object.entries(data));
const details = new Map(Object.entries(detailCopy));

// Text-only overrides. Revert to the original page on a supplier or merchant edit.
function matchesDetail(product: CatalogProduct, text: string) {
  const row = details.get(product.slug);
  if (!row || !product.active || product.promotionEnabled || product.promotionPackagePriceCents != null
    || product.compareAtPriceCents != null || product.stockStatus !== ("stock" in row ? row.stock : "Em estoque")
    || product.name !== row.name || product.mpn !== row.mpn || product.image !== row.image
    || product.priceCents !== row.unit || product.baseBoxPieces !== row.qty || product.baseBoxPriceCents !== row.total
    || product.wholesalePackage !== row.terms || product.descriptionPt !== row.raw || text !== row.before
    || product.gallery.length !== row.gallery.length || product.gallery.some((url, index) => row.gallery[index] !== url)) return;
  const variants = product.skus.filter(sku => sku.active).map(sku => sku.code).sort();
  if (variants.length === row.variants.length && variants.every((code, i) => row.variants[i] === code)) return row.pt;
}

// Strip a superseded supplier notice only on the exact, sellable pack that
// was reviewed. A changed price, variant, image or description needs a new check.
export function verifiedOrderCopy(product: CatalogProduct, text: string, orderable: boolean) {
  // The public image no longer contains the supplier's quote.
  if (product.slug === "cosmetic-set-love-rain-lr91135" && requiresCatalogConfirmation(product) &&
      product.descriptionPt === text && text === "Cosmetic Set Love Rain. Referência LR91135. Imagem integral do fornecedor com preço e apresentação comercial. Confirme disponibilidade e composição antes de fechar o pedido.") {
    return "Cosmetic Set Love Rain. Referência LR91135. Confirme disponibilidade e composição antes de fechar o pedido.";
  }

  const reviewedText = orderable && matchesDetail(product, text);
  if (reviewedText) return reviewedText;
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
