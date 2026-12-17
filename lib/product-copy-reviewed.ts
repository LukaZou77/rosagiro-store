import { productDisplayName } from "./display-text";
import copy from "./product-copy-reviewed-data.json";

// Photo-checked supplier descriptions. Never override a merchant edit or reuse
// the text on a renamed item, changed reference or replacement photograph.
const reviewed = new Map(Object.entries(copy));
export const reviewedCopySlugs = [...reviewed.keys()];

type Source = {
  slug: string; name: string; mpn: string | null; image: string;
  descriptionPt: string; brand: { name: string };
};

export function reviewedCopy(product: Source) {
  const row = reviewed.get(product.slug);
  if (!row || product.descriptionPt.trim() || product.mpn !== row.mpn || product.image !== row.image) return "";
  return productDisplayName(row.name, product.brand.name) === productDisplayName(product.name, product.brand.name)
    ? row.pt : "";
}
