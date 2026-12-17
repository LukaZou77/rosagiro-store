import { requiresCatalogConfirmation } from "./catalog-review";
import photos from "./consultation-photos.json";

// Storefront projection only. Supplier photo references used for verification,
// inventory and historical orders must remain the original database values.
type Listing = { slug: string; promotionEnabled?: boolean; promotionPackagePriceCents?: number | null };
const bySource = new Map(photos.map(row => [row.src, row]));

function displayPhoto(product: Listing, src: string) {
  const row = bySource.get(src);
  if (!row || product.promotionEnabled || product.promotionPackagePriceCents != null ||
      !row.slugs.includes(product.slug) || !requiresCatalogConfirmation(product)) return src;
  // Empty keys are two mismatched secondary boards. Never remove a primary.
  return row.key ? "/catalog/consulta/" + row.key : null;
}

export function storefrontPhoto(product: Listing, src: string) {
  return displayPhoto(product, src) ?? src;
}

export function storefrontGallery(product: Listing, images: string[]) {
  return images.flatMap((src, index) => {
    const url = displayPhoto(product, src);
    return url ? [url] : index === 0 ? [src] : [];
  });
}
