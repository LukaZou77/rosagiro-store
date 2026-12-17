import terms from "./reviewed-package-terms.json";

// Keep the original unit marker for card pricing. Only correct the customer-facing sales terms.
const packs = new Map(Object.entries(terms));
const label = /^Unidade de venda: unidade\. (?:Caixa(?: com|:)|Pacote com) (\d+) unidades( da versão consultada)?(?:(?::|; preço da embalagem) R\$ ([\d.]+,\d{2}))?\.$/u;

export function reviewedPackageLabel(
  product: { slug: string; wholesalePackage: string | null },
  pieces: number | null, cents: number | null
) {
  const pack = packs.get(product.slug);
  if (!pack || pack[0] !== pieces || pack[1] !== cents) return null;
  const match = product.wholesalePackage?.trim().match(label);
  if (!match || Number(match[1]) !== pieces) return null;
  if (match[3] && Number(match[3].replace(/[.,]/g, "")) !== cents) return null;
  return `Venda por embalagem de ${pieces} unidades${match[2] ?? ""}. O preço unitário é apenas uma referência.`;
}

// Some imports repeated the same marker at the start of the body and Product.description.
export function reviewedPackageDescription(product: {
  slug: string; wholesalePackage: string | null; descriptionPt: string;
  baseBoxPieces: number | null; baseBoxPriceCents: number | null; promotionEnabled?: boolean;
}) {
  const prefix = "Unidade de venda: unidade. ";
  const text = product.descriptionPt;
  if (product.promotionEnabled || !text.startsWith(prefix) ||
    !reviewedPackageLabel(product, product.baseBoxPieces, product.baseBoxPriceCents)) return text;
  return text.slice(prefix.length).trim() || text;
}
