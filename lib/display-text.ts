const customerDisplayOverrides = new Map<string, string>([
  ["Acessorios", "Acessórios"],
  ["Acessorio", "Acessório"],
  ["Pinceis", "Pincéis"],
  ["necessaires", "nécessaires"]
]);

export function customerDisplayText(value: string) {
  const direct = customerDisplayOverrides.get(value);
  if (direct) return direct;

  return value
    .replace(/\bAcessorios\b/g, "Acessórios")
    .replace(/\bAcessorio\b/g, "Acessório")
    .replace(/\bPinceis\b/g, "Pincéis")
    .replace(/\bnecessaires\b/g, "nécessaires");
}

// This supplier placeholder is not a public brand. Product URLs remain unchanged.
export function isMissingBrand(value: string) {
  return /^marca[\s-]+n[aã]o[\s-]+informada$/i.test(value.trim().normalize("NFC"));
}

export function shouldDisplayProductBrand(brandName: string) {
  return Boolean(brandName.trim()) && !isMissingBrand(brandName);
}

export function publicBrandName(brandName: string) {
  return shouldDisplayProductBrand(brandName) ? brandName : "";
}

export function isStorefrontBrand(brand: { name: string; slug: string }) {
  return shouldDisplayProductBrand(brand.name) && !isMissingBrand(brand.slug);
}

// A historical product name can retain the prefix after its real brand is verified.
export function productDisplayName(name: string, brandName = "") {
  if (isMissingBrand(name)) return publicBrandName(brandName) || "Produto";
  return name.replace(/^\s*marca\s+n[aã]o\s+informada\s*[:\-]?\s+/i, "");
}
