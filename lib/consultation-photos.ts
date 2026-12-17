import { requiresCatalogConfirmation } from "./catalog-review";
import consultationListings from "./consultation-status-photos.json";
import photos from "./consultation-photos.json";

// Storefront projection only. Supplier photo references used for verification,
// inventory and historical orders must remain the original database values.
type Listing = { slug: string; stockStatus?: string | null; promotionEnabled?: boolean; promotionPackagePriceCents?: number | null };
// These listings already use the stock status for inquiries. Leave ordering rules untouched.
const byStatus = new Set(consultationListings);
const bySource = new Map(photos.map(row => [row.src, row]));

export function storefrontPhoto(product: Listing, src: string) {
  const row = bySource.get(src);
  if (!row || product.promotionEnabled || product.promotionPackagePriceCents != null ||
      !row.slugs.includes(product.slug)) return src;
  const inquiryOnly = product.stockStatus === "Sob consulta" && byStatus.has(product.slug);
  if (!inquiryOnly && !requiresCatalogConfirmation(product)) return src;
  return "/catalog/consulta/" + row.key;
}

export function storefrontGallery(product: Listing, images: string[]) {
  return images.map(src => storefrontPhoto(product, src));
}
