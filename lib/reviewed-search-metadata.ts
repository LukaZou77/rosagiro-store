import type { CatalogProduct } from "@/lib/catalog";
import data from "./reviewed-search-data.json";

type Identity = { name: string; mpn: string | null; image: string };
const titles = new Map<string, Identity & { volumeMl: number; title: string }>(Object.entries(data.titles));
const summaries = new Map<string, Identity & { label: string }>(Object.entries(data.summaries));
const skus = new Map(Object.entries(data.skus));

function matches(product: CatalogProduct, entry: Identity) {
  return product.name === entry.name && product.mpn === entry.mpn && product.image === entry.image;
}

export function reviewedSearchMetadata(product: CatalogProduct, title: string, description: string) {
  const current = { title, description };
  if (!product.active || product.promotionEnabled) return current;
  const heading = titles.get(product.slug);
  if (heading && matches(product, heading) && title === product.name) {
    const volume = product.descriptionPt.match(/^(\d+) ml(?:\s|$)/);
    if (volume && Number(volume[1]) === heading.volumeMl) return { title: heading.title, description };
  }

  // Retain the current consultation terms, price source and order minimum verbatim.
  const summary = summaries.get(product.slug);
  if (summary && matches(product, summary)
    && /^Preço unitário(?: da imagem)?: R\$[\s\d.,]+\. Embalagem e preço via WhatsApp\. Pedido mínimo R\$[\s\d.,]+\.$/.test(description)) {
    return { title, description: `${summary.label} ${description}` };
  }
  return current;
}

// An internal SKU can identify one verified listing, never an MPN, GTIN or group of variants.
export function reviewedMerchantSku(product: CatalogProduct, pieces: number, price: number) {
  const item = skus.get(product.slug);
  if (!item || !product.active || product.promotionEnabled || product.mpn || product.skus.length !== 1
    || item.qty !== pieces || item.total !== price || item.name !== product.name || item.image !== product.image
    || product.stockStatus !== "Em estoque" || product.priceCents * pieces !== price) return undefined;
  const [sku] = product.skus;
  return sku.active && sku.code === item.code && sku.name === item.code && product.name.endsWith(` ${sku.code}`)
    && sku.image === product.image && sku.priceCents === product.priceCents ? sku.code : undefined;
}
