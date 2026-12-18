"use server";

import { ProductCard } from "@/components/ProductCard";
import { getSavedProducts } from "@/lib/catalog";
import { boxParent, hasReferenceBoxes, referenceBoxes } from "@/lib/catalog-boxes";
import { requiresCatalogConfirmation } from "@/lib/catalog-review";
import { publicBrandName } from "@/lib/display-text";
import { productWholesalePackagePieces } from "@/lib/product-wholesale";
import { validSlug } from "@/lib/shopping-library";
import type { Suggestion } from "@/lib/store-search";
import { getStoreProfile } from "@/lib/store-profile";
import type { ReactNode } from "react";

export type RecentProduct = { suggestion: Suggestion; card: ReactNode };

export async function loadHomeRecent(slugs: string[]): Promise<RecentProduct[]> {
  // Only public product keys are accepted. Session and history stay in the browser.
  if (!Array.isArray(slugs) || !slugs.length || slugs.length > 4 || !slugs.every(validSlug)) {
    throw new Error("Seleção inválida.");
  }
  const [products, profile] = await Promise.all([
    getSavedProducts([...new Set(slugs.map(boxParent))]),
    getStoreProfile()
  ]);
  const bySlug = new Map(products.map(product => [product.slug, product]));
  return slugs.flatMap(slug => {
    const product = bySlug.get(boxParent(slug));
    if (!product) return [];
    const family = hasReferenceBoxes(product.slug);
    const boxes = referenceBoxes(product);
    const option = slug === product.slug ? undefined : boxes?.options.find(row => row.key === slug);
    if (slug !== product.slug && !option) return [];
    const card = option ? { ...product, matchedCodes: [option.sku.code] } : product;
    const photo = family ? (option ? (option.total ? option.image : null) : boxes?.available[0]?.image) : product.image;
    return [{
      suggestion: {
        slug,
        name: product.name,
        brand: publicBrandName(product.brand.name),
        photo: photo ?? "",
        pieces: family ? (option?.total ? boxes?.units ?? null : null)
          : requiresCatalogConfirmation(product) ? null : productWholesalePackagePieces(product)
      },
      card: <ProductCard product={card} whatsappPhone={profile.whatsapp} cardLayout="home" />
    }];
  });
}
