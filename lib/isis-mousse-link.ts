import { productCanonicalAliases } from "./product-canonical";

const targetSlug = "isis-mousse-de-limpeza-facial-acido-hialuronico-is104";

type Product = {
  slug: string;
  name: string;
  brand: { slug: string };
  active: boolean;
};

export async function isisMousseLink(
  brandSlug: string,
  page: number,
  cards: readonly Product[],
  getProduct: (slug: string) => Promise<Product | null>
) {
  if (brandSlug !== "isis" || page !== 1 || productCanonicalAliases[targetSlug]) return null;
  if (cards.some(card => card.slug === targetSlug)) return null;
  const hasOtherMousse = cards.some(card =>
    card.active && card.brand.slug === "isis" &&
    card.slug === "mousse-de-limpeza-facial-isis-makeup-is1035" &&
    card.name === "Mousse de Limpeza Facial Isis Makeup IS1035"
  );
  if (!hasOtherMousse) return null;

  // An optional cross-reference must not prevent the brand grid from rendering.
  const product = await getProduct(targetSlug).catch(() => null);
  if (!product?.active || product.slug !== targetSlug || product.brand.slug !== "isis" ||
      product.name !== "Isis Mousse de limpeza facial Ácido Hialurônico IS104") return null;
  return `/produto/${targetSlug}`;
}
