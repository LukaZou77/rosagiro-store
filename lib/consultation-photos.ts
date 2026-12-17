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

// The secondary photo belongs to another model. Never hide a replacement or a sibling listing.
const unrelatedPackaging = new Map<string, string>([
  ["primer-facial-amor-anjo-202503-115b", "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/primer-facial-amor-anjo-202503-115b/package-202503_115b.jpg"],
  ["gloss-sos-bocao-colors-volume-labial-vivai-310011-06", "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/gloss-sos-bocao-colors-volume-labial-vivai-310011-06/package-clean-310011.jpg"],
  ["iluminador-liquido-splash-ilume-vivai-124911-02", "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/iluminador-liquido-splash-ilume-vivai-124911-02/package-clean-124911.jpg"],
  ["mascara-de-cilios-eyelashes-vivai-222811", "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/mascara-de-cilios-eyelashes-vivai-222811/package-clean-222811.jpg"],
  ["mascara-de-cilios-mask-bordo-vivai-223111", "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/mascara-de-cilios-mask-bordo-vivai-223111/package-clean-223111.jpg"],
  ["mascara-de-cilios-viv-222311", "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/mascara-de-cilios-viv-222311/package-clean-222311.jpg"]
]);

export function storefrontPhoto(product: Listing, src: string) {
  if (unrelatedPackaging.get(product.slug) === src && !product.promotionEnabled &&
      product.promotionPackagePriceCents == null && requiresCatalogConfirmation(product)) return "";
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
