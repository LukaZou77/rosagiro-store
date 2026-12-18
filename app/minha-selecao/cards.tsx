import "server-only";

import { ProductCard } from "@/components/ProductCard";
import { getSavedProducts } from "@/lib/catalog";
import { boxParent, referenceBoxes } from "@/lib/catalog-boxes";
import { validSlug } from "@/lib/shopping-library";
import { getStoreProfile } from "@/lib/store-profile";

// Return rendered cards, never raw stock or private catalog fields. The
// browser owns the selection. Only the current batch of public keys is sent.
export async function selectionCards(slugs: string[]) {
  if (!Array.isArray(slugs) || !slugs.length || slugs.length > 24 || !slugs.every(validSlug)) {
    throw new Error("Seleção inválida.");
  }
  const [products, profile] = await Promise.all([
    getSavedProducts([...new Set(slugs.map(boxParent))]), getStoreProfile()
  ]);
  const bySlug = new Map(products.map(product => [product.slug, product]));
  return slugs.map(key => {
    const product = bySlug.get(boxParent(key));
    if (!product) return null;
    const option = key === product.slug ? null : referenceBoxes(product)?.options.find(o => o.key === key);
    if (key !== product.slug && !option) return null;
    const card = option ? { ...product, matchedCodes: [option.sku.code] } : product;
    return <ProductCard key={key} product={card} whatsappPhone={profile.whatsapp} cardLayout="home" selection />;
  });
}
