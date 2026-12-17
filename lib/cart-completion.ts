import { productDisplayName, publicBrandName } from "@/lib/display-text";
import { hasReferenceBoxes } from "@/lib/catalog-boxes";
import {
  productWholesaleLineTotalCents,
  productWholesalePackagePieces,
  productWholesalePackagePriceCents,
  productWholesaleOrderQuantityLimit
} from "@/lib/product-wholesale";
import { siteConfig } from "@/lib/site-config";

export type CartCompletionProduct = {
  slug: string;
  name: string;
  image: string;
  priceCents: number;
  baseBoxPriceCents?: number | null;
  baseBoxPieces?: number | null;
  promotionEnabled?: boolean;
  promotionPackagePriceCents?: number | null;
  wholesalePackage?: string | null;
  descriptionPt?: string | null;
  stockStatus?: string | null;
  badges: string[];
  active: boolean;
  rating?: number;
  reviewCount?: number;
  brand: { name: string };
  category: { slug: string; label?: string };
  inventory: { quantity: number } | null;
  skus?: Array<{ priceCents?: number | null; quantity: number; active: boolean }>;
};

export type CartCompletionLine = {
  slug: string;
  quantity: number;
};

export type CartCompletionRecommendation = {
  slug: string;
  name: string;
  brandName: string;
  image: string;
  priceCents: number;
  packagePriceCents: number;
  quantityLimit: number;
  packagePieces: number;
  reason: string;
};

type RecommendationOptions = {
  currentCategorySlug?: string;
  preferredCategorySlugs?: string[];
  excludeSlug?: string;
  limit?: number;
  minimumOrderCents?: number;
  cartSubtotalCents?: number;
};

function recommendationReason(product: CartCompletionProduct, packagePrice: number, remainingCents: number, preferredCategories: Set<string>) {
  if (remainingCents > 0 && packagePrice <= remainingCents) return "Ajuda a fechar o mínimo";
  if (preferredCategories.has(product.category.slug)) return "Combina com sua lista";
  if (/mais vendido|favorito|destaque|novo/i.test(product.badges.join(" "))) return "Boa saída para reposição";
  return "Disponível para adicionar";
}

export function getCartCompletionRecommendations(
  products: CartCompletionProduct[],
  cart: CartCompletionLine[],
  options: RecommendationOptions = {}
): CartCompletionRecommendation[] {
  const minimumOrderCents = options.minimumOrderCents ?? siteConfig.wholesale.minimumOrderCents;
  const limit = options.limit ?? 4;
  const cartQuantityBySlug = new Map(cart.map((item) => [item.slug, Math.max(0, Math.floor(item.quantity || 0))]));
  const productBySlug = new Map(products.map((product) => [product.slug, product]));
  const cartSubtotal =
    options.cartSubtotalCents ??
    cart.reduce((sum, item) => {
      const product = productBySlug.get(item.slug);
      return product ? sum + productWholesaleLineTotalCents(product, item.quantity) : sum;
    }, 0);
  const remainingCents = Math.max(0, minimumOrderCents - cartSubtotal);
  const preferredCategories = new Set<string>();

  if (options.currentCategorySlug) preferredCategories.add(options.currentCategorySlug);
  for (const categorySlug of options.preferredCategorySlugs || []) {
    if (categorySlug) preferredCategories.add(categorySlug);
  }
  for (const item of cart) {
    const product = productBySlug.get(item.slug);
    if (product?.category.slug) preferredCategories.add(product.category.slug);
  }

  return products
    .flatMap((product) => {
      if (!product.active || hasReferenceBoxes(product.slug) || product.slug === options.excludeSlug || cartQuantityBySlug.has(product.slug)) return [];
      const packagePieces = productWholesalePackagePieces(product);
      const packagePrice = productWholesalePackagePriceCents(product);
      const quantityLimit = productWholesaleOrderQuantityLimit(product);
      if (!packagePieces || !packagePrice || quantityLimit < packagePieces) return [];

      const sameCategory = preferredCategories.has(product.category.slug);
      const badgeBoost = /mais vendido|favorito|destaque|novo/i.test(product.badges.join(" ")) ? 1 : 0;
      const fitsGap = remainingCents > 0 && packagePrice <= remainingCents;
      const nearGap = remainingCents > 0 ? Math.max(0, 30 - Math.floor(Math.abs(packagePrice - remainingCents) / 1000)) : 0;
      const score =
        (fitsGap ? 90 : 0) +
        nearGap +
        (sameCategory ? 32 : 0) +
        (badgeBoost ? 18 : 0) +
        Math.min(quantityLimit, 18) +
        Math.min(product.reviewCount || 0, 20) / 4;

      return [{
        product,
        score,
        quantityLimit,
        packagePieces,
        packagePrice
      }];
    })
    .sort((a, b) => b.score - a.score || a.packagePrice - b.packagePrice || a.product.name.localeCompare(b.product.name))
    .slice(0, limit)
    .map(({ product, quantityLimit, packagePieces, packagePrice }) => ({
      slug: product.slug,
      name: productDisplayName(product.name, product.brand.name),
      brandName: publicBrandName(product.brand.name),
      image: product.image,
      priceCents: product.priceCents,
      packagePriceCents: packagePrice,
      quantityLimit,
      packagePieces,
      reason: recommendationReason(product, packagePrice, remainingCents, preferredCategories)
    }));
}
