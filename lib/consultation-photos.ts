import { requiresCatalogConfirmation } from "./catalog-review";
import photos from "./consultation-photos.json";

// Storefront projection only. Supplier photo references used for verification,
// inventory and historical orders must remain the original database values.
type Listing = { slug: string; stockStatus?: string | null; promotionEnabled?: boolean; promotionPackagePriceCents?: number | null };
const bySource = new Map(photos.map(row => [row.src, row]));

// The current HB-704 references show a different highlighter. Keep replacement photos eligible.
const mismatchedPhotos = new Set([
  "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/mascara-facial-de-tecido-ruby-skin-ruby-rose-hb-704/sku-01-hb_704.jpg",
  "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/mascara-facial-de-tecido-ruby-skin-ruby-rose-hb-704/sku-02-hb_704.jpg",
  "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/mascara-facial-de-tecido-ruby-skin-ruby-rose-hb-704/package-hb_704.jpg",
]);

export function storefrontPhoto(product: Listing, src: string) {
  if (product.slug === "mascara-facial-de-tecido-ruby-skin-ruby-rose-hb-704" &&
      !product.promotionEnabled && product.promotionPackagePriceCents == null &&
      mismatchedPhotos.has(src) && requiresCatalogConfirmation(product)) return "";
  const row = bySource.get(src);
  if (!row || product.promotionEnabled || product.promotionPackagePriceCents != null ||
      !row.slugs.includes(product.slug)) return src;
  if (!requiresCatalogConfirmation(product)) return src;
  return "/catalog/consulta/" + row.key;
}

export function storefrontGallery(product: Listing, images: string[]) {
  return images.map(src => storefrontPhoto(product, src)).filter(Boolean);
}
