import type { CatalogProduct } from "@/lib/catalog";
import { createHash } from "node:crypto";
import { requiresCatalogConfirmation } from "./catalog-review";
import { reviewedCopy } from "./product-copy-reviewed";
import snippetCopy from "./reviewed-search-snippets.json";
import consultationCopy from "./reviewed-consultation-search.json";
import data from "./reviewed-search-data.json";
import catalogSkus from "./reviewed-catalog-skus.json";
import packs from "./reviewed-pack-copy.json";

type Identity = { name: string; mpn: string | null; image: string };
const titles = new Map<string, Identity & { volumeMl: number; title: string }>(Object.entries(data.titles));
const summaries = new Map<string, Identity & { label: string }>(Object.entries(data.summaries));
const skus = new Map(Object.entries(data.skus));
const packCopy = new Map(Object.entries(packs));
const consultations = new Map<string, { source: string; description: string }>(Object.entries(consultationCopy));
const snippets = new Map(Object.entries(snippetCopy));

// An editorial description is valid only for the reviewed listing and variants.
// Hash just these fields so we don't ship duplicate supplier copy and photo URLs.
export function consultationSignature(p: CatalogProduct) {
  return createHash("sha256").update(JSON.stringify([
    p.id, p.slug, p.name, p.brand.name, p.category.slug, p.subcategory, p.mpn, p.gtin,
    p.volume, p.descriptionPt, p.image, p.gallery, p.stockStatus, p.wholesalePackage,
    p.skus.map(s => [s.code, s.name, s.image, s.active])
  ])).digest("hex");
}

// Full supplier references may include a variant suffix omitted from the display name.
// Require an exact photo, single active selection and unchanged pack before using it.
export function matchedPack(product: CatalogProduct) {
  const pack = packCopy.get(product.slug);
  if (!pack || !product.active || product.promotionEnabled || product.mpn || product.stockStatus !== "Em estoque"
    || product.name !== pack.name || product.descriptionPt !== pack.before || product.image !== pack.image
    || product.gallery.length !== 1 || product.gallery[0] !== pack.gallery || product.skus.length !== 1
    || product.baseBoxPieces !== pack.qty || product.baseBoxPriceCents !== pack.total
    || product.priceCents * pack.qty !== pack.total) return undefined;
  const [sku] = product.skus;
  if (sku.active && sku.code === pack.code && sku.name === pack.code && sku.priceCents === product.priceCents
    && sku.image === pack.image) return pack;
}

function matches(product: CatalogProduct, entry: Identity) {
  return product.name === entry.name && product.mpn === entry.mpn && product.image === entry.image;
}

export function reviewedSearchMetadata(product: CatalogProduct, title: string, description: string) {
  const current = { title, description };
  if (!product.active || product.promotionEnabled) return current;
  // Use the photo-reviewed identity and the actual order pack, never quantities in a photo.
  // Only extend the two standard live purchase sentences. Keep price, status and minimum intact.
  const snippet = snippets.get(product.slug);
  if (snippet && product.promotionPackagePriceCents == null && product.stockStatus === "Em estoque"
    && !product.gtin && product.skus.length === 0 && product.gallery.length === 1 && product.gallery[0] === product.image
    && product.brand.name === snippet.brand && product.volume === snippet.volume
    && product.baseBoxPieces === snippet.qty && reviewedCopy(product)
    && (title === product.name || title === `${product.name} | ${product.brand.name}`)
    && description.startsWith(product.name)) {
    const terms = description.slice(product.name.length).match(
      /^(?: no atacado)?\. (R\$ [\d.]+,\d{2} por embalagem)((?:, disponível|\. Disponível) para pedido\. Pedido mínimo R\$ [\d.]+,\d{2}\.)$/
    );
    if (terms) {
      const text = `${snippet.lead}. ${terms[1]} com ${snippet.qty} ${snippet.unit}${terms[2]}`;
      if (text.length <= 130) return { title: snippet.title, description: text };
    }
  }
  const consultation = consultations.get(product.slug);
  if (consultation && product.promotionPackagePriceCents == null && requiresCatalogConfirmation(product)
    && description === "Confirme estoque, preço e quantidade por embalagem pelo WhatsApp."
    && consultation.source === consultationSignature(product)) {
    return { title, description: consultation.description };
  }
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

type CatalogListing = {
  sku: string; name: string; brand: string; image: string; unit: number;
  qty: number; total: number; status: string; codes: string[];
};
const catalogListings = new Map<string, CatalogListing>(Object.entries(catalogSkus));

// One sellable package can contain several shades. Never select a child code for the whole package.
function catalogPackageSku(product: CatalogProduct, pieces: number, price: number) {
  const listing = catalogListings.get(product.slug);
  if (!listing || !product.active || product.promotionEnabled || product.mpn || product.gtin
    || product.name !== listing.name || product.brand.slug !== listing.brand || product.image !== listing.image
    || product.stockStatus !== listing.status || product.priceCents !== listing.unit
    || product.baseBoxPieces !== pieces || pieces !== listing.qty
    || product.baseBoxPriceCents !== price || price !== listing.total) return undefined;
  const codes = product.skus.filter(sku => sku.active).map(sku => sku.code).sort();
  if (codes.length === listing.codes.length && codes.every((code, i) => code === listing.codes[i])) {
    return listing.sku;
  }
}

// An internal SKU can identify one verified listing, never an MPN, GTIN or group of variants.
export function reviewedMerchantSku(product: CatalogProduct, pieces: number, price: number) {
  const pack = matchedPack(product);
  if (pack && pack.qty === pieces && pack.total === price) return pack.code;
  const item = skus.get(product.slug);
  if (!item) return catalogPackageSku(product, pieces, price);
  if (!product.active || product.promotionEnabled || product.mpn || product.skus.length !== 1
    || item.qty !== pieces || item.total !== price || item.name !== product.name || item.image !== product.image
    || product.stockStatus !== "Em estoque" || product.priceCents * pieces !== price) return undefined;
  const [sku] = product.skus;
  return sku.active && sku.code === item.code && sku.name === item.code && product.name.endsWith(` ${sku.code}`)
    && sku.image === product.image && sku.priceCents === product.priceCents ? sku.code : undefined;
}
