// Explicit product holds after catalog review. A missing feed never triggers a hold.
export const catalogReviewSlugs = [
  "base-liquida-soft-matte-fenzza-fz35038",
  "base-liquida-soft-matte-fenzza-fz35038-a",
  "base-liquida-full-cover-febella-bb50410",
  "base-liquida-full-cover-febella-bb50410-01"
];

export function requiresCatalogConfirmation(product: { slug?: string }) {
  return Boolean(product.slug && catalogReviewSlugs.includes(product.slug));
}

const detailCorrections = new Map([
  ["base-liquida-soft-matte-fenzza-fz35038", {
    photo: "/products/base-liquida-soft-matte-fenzza-fz35038/package-fz35038.jpg",
    before: "Este anúncio reúne 3 variações cadastradas; confira os códigos e as imagens antes de escolher.",
    after: "As fotos mostram exemplos de tons. A embalagem é fechada e não é possível escolher as cores."
  }],
  ["base-liquida-full-cover-febella-bb50410", {
    photo: "/products/base-liquida-full-cover-febella-bb50410/package-bb50410.jpg",
    before: "Este anúncio corresponde ao código BB50410; as imagens mostram a apresentação cadastrada.",
    after: ""
  }]
]);

// Apply after assembling the gallery, since the same photo can also come from a SKU.
export function reviewedProductDetail(slug: string, gallery: string[], description: string) {
  const correction = detailCorrections.get(slug);
  if (!correction) return { gallery, description };
  return {
    gallery: gallery.filter((src) => !src.split(/[?#]/, 1)[0].endsWith(correction.photo)),
    description: description.replace(correction.before, correction.after).trim()
  };
}

export function reviewedWholesaleText(product: { slug: string; wholesalePackage: string | null }) {
  if (requiresCatalogConfirmation(product)) return "Confirme o preço e a quantidade por embalagem pelo WhatsApp.";
  if (product.slug === "base-liquida-matte-yoyo-maquiamor-yya-a25" &&
    product.wholesalePackage?.trim() === "Unidade de venda: unidade. Caixa com 36 unidades: R$ 180,00.") {
    return "Venda somente por embalagem fechada. O preço por unidade é apenas uma referência.";
  }
  return product.wholesalePackage;
}
