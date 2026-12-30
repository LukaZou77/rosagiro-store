import { verifiedOrderCopy } from "./verified-order-copy";
import { requiresCatalogConfirmation, reviewedFragranceGallery, reviewedOrderDescription } from "@/lib/catalog-review";
import { reviewedCopy } from "@/lib/product-copy-reviewed";
import type { Metadata } from "next";
import type { CatalogProduct } from "@/lib/catalog";
import { reviewedMerchantSku } from "@/lib/reviewed-search-metadata";
import reviewedProductVolumes from "@/lib/reviewed-product-volumes.json";
import type { CatalogPriceRange } from "@/lib/catalog-price-range";
import { money } from "@/lib/money";
import { productOrderQuantityLimit } from "@/lib/product-conversion";
import { catalogUnitPrice, productEditorialDescription, productWholesalePackagePieces, productWholesalePackagePriceCents } from "@/lib/product-wholesale";
import { productDisplayName, shouldDisplayProductBrand } from "@/lib/display-text";
import { isProductStockConsultationRequired, isSourceCatalogConsultationProduct, sourceCatalogPriceLabel } from "@/lib/source-catalog-product";
import { pickupAddressLine, siteConfig, siteUrl } from "@/lib/site-config";
import type { StoreProfileView } from "@/lib/store-profile-public";
import { storeSocialLinks } from "@/lib/store-profile-public";

type ReviewedProductVolume = {
  name: string;
  brandSlug: string;
  original: string;
  replacement: string | null;
  additionalNames?: readonly string[];
  allowPromotion?: boolean;
  netContent?: boolean;
};

const reviewedVolumes: Readonly<Record<string, ReviewedProductVolume | undefined>> = reviewedProductVolumes;

type BreadcrumbEntry = {
  name: string;
  path: string;
};

type ItemListEntry = {
  name: string;
  path: string;
};

type GuideArticleJsonLdInput = {
  slug: string;
  title: string;
  excerpt: string;
  coverImage?: string | null;
  coverImageAlt?: string | null;
  authorName?: string | null;
  reviewerName?: string | null;
  reviewedAt?: Date | null;
  sourceNotes?: string | null;
  publishedAt?: Date | null;
  updatedAt: Date;
};

type CatalogIndexingInput = {
  path: string;
  page: number;
  query: string;
  brand: string;
  subcategory?: string;
  stockFilter: string;
  priceRange?: CatalogPriceRange;
  sort: string;
  totalPages: number;
};

export const MIN_INDEXABLE_BRAND_PRODUCTS = 3;
export const META_DESCRIPTION_MAX_LENGTH = 130;

function normalizeDescription(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function compactText(value: string, maxLength = 155) {
  const text = normalizeDescription(value);
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength - 3).trimEnd()}...`;
}

function catalogMetaDescription(candidates: string[], fallback: string) {
  return candidates.map(normalizeDescription).find((description) => description.length <= META_DESCRIPTION_MAX_LENGTH)
    ?? normalizeDescription(fallback);
}

function absoluteImageUrl(path: string | null | undefined) {
  if (!path) return siteUrl(siteConfig.brandAssets.ogImage);
  try {
    return new URL(path).toString();
  } catch {
    return siteUrl(path.startsWith("/") ? path : `/${path}`);
  }
}

function publicEmail(value: string) {
  return /(?:\.local$|@example\.|@test\.|contato@(?:rosagiro|belaviva)\.local$)/i.test(value) ? undefined : value;
}

function publicPhone(value: string) {
  return /90000|0000-0000|00000000/.test(value) ? undefined : value;
}

function pickupAddress() {
  const pickup = siteConfig.pickupLocation;
  return {
    "@type": "PostalAddress",
    streetAddress: pickup.streetAddress,
    addressLocality: pickup.city,
    addressRegion: pickup.state,
    postalCode: pickup.postalCode,
    addressCountry: pickup.country
  };
}

function merchantReturnPolicyId() {
  return siteUrl("/trocas-e-devolucoes#policy");
}

function merchantReturnPolicy() {
  return {
    "@type": "MerchantReturnPolicy",
    "@id": merchantReturnPolicyId(),
    applicableCountry: "BR",
    merchantReturnLink: siteUrl("/trocas-e-devolucoes")
  };
}

export function publicCanonical(path = "") {
  return siteUrl(path);
}

export function noIndexMetadata(title: string, description = siteConfig.description): Metadata {
  return {
    title,
    description,
    robots: {
      index: false,
      follow: false
    }
  };
}

export function storefrontMetadata(input: {
  title: string;
  description: string;
  path: string;
  image?: string | null;
  type?: "website" | "article";
}): Metadata {
  const canonical = publicCanonical(input.path);
  // Keep editorial copy intact so conditions such as freight approval survive.
  const description = normalizeDescription(input.description);
  const usesDefaultImage = !input.image;
  const image = absoluteImageUrl(input.image || siteConfig.brandAssets.ogImage);
  const openGraphImage = usesDefaultImage
    ? {
        url: image,
        width: 1200,
        height: 630,
        alt: `${siteConfig.name} - cosméticos no atacado`
      }
    : { url: image };

  return {
    title: input.title,
    description,
    alternates: { canonical },
    openGraph: {
      type: input.type || "website",
      locale: "pt_BR",
      siteName: siteConfig.name,
      title: input.title,
      description,
      url: canonical,
      images: [openGraphImage]
    },
    twitter: {
      card: "summary_large_image",
      title: input.title,
      description,
      images: [image]
    }
  };
}

export function catalogIndexing(input: CatalogIndexingInput) {
  const hasFilters = Boolean(
    input.query || input.brand !== "all" || input.subcategory || input.stockFilter !== "all" ||
    (input.priceRange && input.priceRange !== "all") || input.sort !== "featured"
  );
  const pageOutOfRange = input.page > Math.max(1, input.totalPages);
  const canonicalPath = !hasFilters && input.page > 1 && !pageOutOfRange ? `${input.path}?page=${input.page}` : input.path;

  return {
    canonicalPath,
    shouldNoIndex: hasFilters || pageOutOfRange
  };
}

export function brandMetadataTitle(name: string, page = 1) {
  return page > 1 ? `${name} no atacado - página ${page}` : `${name} no atacado para revenda`;
}

export function brandMetaDescription(name: string, count: number, page = 1) {
  const opening = page > 1 ? `Página ${page}: ` : "";
  const products = `${count} ${count === 1 ? "produto" : "produtos"} por embalagem fechada`;
  const minimum = siteConfig.wholesale.minimumOrderLabel;
  const conditions = `${products}. Pedido mínimo de ${minimum}. Entrega no Brasil.`;
  return catalogMetaDescription([
    `${opening}${name} no atacado para revenda: ${products}, pedido mínimo de ${minimum} e entrega no Brasil.`,
    `${opening}${name} no atacado. ${conditions}`,
    `${opening}${name}. ${conditions}`
  ], `${opening}${conditions}`);
}

export function brandIntroText(name: string, count: number) {
  return normalizeDescription(
    `${count} ${count === 1 ? "produto" : "produtos"} ${name} no atacado para lojistas e revendedores. Combine embalagens fechadas no pedido mínimo de ${siteConfig.wholesale.minimumOrderLabel} e consulte a entrega por CEP.`
  );
}

export function brandDisplayDescription(value: string) {
  const description = value.replace(/\s+/g, " ").trim();
  if (!description || /a ajustar/i.test(description) || /^.+\s+no atacado RosaGiro\.?$/i.test(description)) return "";
  return description;
}

export function storeJsonLd(profile: StoreProfileView) {
  const socials = storeSocialLinks(profile).map((link) => link.href);
  const email = publicEmail(profile.email);
  const telephone = publicPhone(profile.whatsapp);
  const address = pickupAddress();
  return {
    "@context": "https://schema.org",
    "@type": "Store",
    "@id": siteUrl("/#store"),
    name: profile.storeName || siteConfig.name,
    legalName: siteConfig.businessIdentity.legalName,
    taxID: siteConfig.businessIdentity.taxId,
    url: siteUrl(),
    description: siteConfig.description,
    email,
    telephone,
    address,
    areaServed: "BR",
    hasMerchantReturnPolicy: merchantReturnPolicy(),
    parentOrganization: {
      "@type": "Organization",
      "@id": siteUrl("/#organization"),
      name: siteConfig.businessIdentity.legalName,
      legalName: siteConfig.businessIdentity.legalName,
      taxID: siteConfig.businessIdentity.taxId,
      address: {
        "@type": "PostalAddress",
        streetAddress: siteConfig.businessIdentity.legalAddress.streetAddress,
        addressLocality: siteConfig.businessIdentity.legalAddress.city,
        addressRegion: siteConfig.businessIdentity.legalAddress.state,
        postalCode: siteConfig.businessIdentity.legalAddress.postalCode,
        addressCountry: siteConfig.businessIdentity.legalAddress.country
      },
      location: [
        {
          "@type": "Place",
          name: `Ponto de retirada - ${siteConfig.pickupLocation.name}`,
          address
        }
      ]
    },
    sameAs: socials.length ? socials : undefined
  };
}

export function websiteJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": siteUrl("/#website"),
    name: siteConfig.name,
    url: siteUrl(),
    inLanguage: "pt-BR",
    potentialAction: {
      "@type": "SearchAction",
      target: `${siteUrl("/categoria/all")}?q={search_term_string}`,
      "query-input": "required name=search_term_string"
    }
  };
}

export function breadcrumbJsonLd(items: BreadcrumbEntry[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: siteUrl(item.path)
    }))
  };
}

export function itemListJsonLd(items: ItemListEntry[]) {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      url: siteUrl(item.path)
    }))
  };
}

export function guideArticleJsonLd(article: GuideArticleJsonLdInput) {
  const url = siteUrl(`/guias/${article.slug}`);
  const publishedAt = article.publishedAt || article.updatedAt;
  const authorName = article.authorName || siteConfig.name;
  const reviewerName = article.reviewerName || undefined;
  const isStoreAuthor = authorName === siteConfig.name || authorName === "Equipe RosaGiro";
  const isStoreReviewer = reviewerName === siteConfig.name || reviewerName === "Equipe RosaGiro";
  return {
    "@context": "https://schema.org",
    "@type": "Article",
    "@id": siteUrl(`/guias/${article.slug}#article`),
    headline: article.title,
    description: compactText(article.excerpt, 240),
    image: article.coverImage ? [absoluteImageUrl(article.coverImage)] : undefined,
    inLanguage: "pt-BR",
    datePublished: publishedAt.toISOString(),
    dateModified: article.updatedAt.toISOString(),
    author: {
      "@type": isStoreAuthor ? "Organization" : "Person",
      name: authorName
    },
    reviewedBy: reviewerName
      ? {
          "@type": isStoreReviewer ? "Organization" : "Person",
          name: reviewerName
        }
      : undefined,
    dateReviewed: article.reviewedAt?.toISOString(),
    citation: article.sourceNotes || undefined,
    mainEntityOfPage: url,
    publisher: {
      "@id": siteUrl("/#store")
    }
  };
}

// A merchant SKU is not a manufacturer part number. Do not guess a code from
// the title, a barcode, an internal id or one shade of a multi-option product.
function singleListedSku(product: CatalogProduct) {
  if (product.skus.length !== 1 || !product.skus[0].active) return undefined;
  const code = product.skus[0].code?.trim();
  return code && /^[A-Za-z][A-Za-z0-9./-]*\d[A-Za-z0-9./-]*$/.test(code)
    && product.name.endsWith(` ${code}`) ? code : undefined;
}

export function productJsonLd(product: CatalogProduct, canonicalSlug = product.slug) {
  const url = siteUrl(`/produto/${canonicalSlug}`);
  const consultationOnly = isProductStockConsultationRequired(product);
  const packagePieces = productWholesalePackagePieces(product);
  const packagePrice = productWholesalePackagePriceCents(product);
  if (!product.active || consultationOnly || !packagePieces || !packagePrice) return null;

  const inStock = productOrderQuantityLimit(product) >= packagePieces;
  const name = productDisplayName(product.name, product.brand.name);
  const volumeReview = canonicalSlug === product.slug && Object.hasOwn(reviewedVolumes, canonicalSlug)
    ? reviewedVolumes[canonicalSlug]
    : undefined;
  const matchedVolume = volumeReview && volumeReview.original === product.volume
    && (volumeReview.name === name || volumeReview.additionalNames?.includes(name))
    && volumeReview.brandSlug === product.brand.slug
    && (!product.promotionEnabled || volumeReview.allowPromotion === true)
    ? volumeReview
    : undefined;
  const volume = matchedVolume ? matchedVolume.replacement : product.volume;
  const images = Array.from(
    new Set(
      [product.image, ...reviewedFragranceGallery(product.slug, product.gallery), ...product.skus.filter((sku) => sku.active).map((sku) => sku.image)]
        .filter((image): image is string => Boolean(image))
        .map(absoluteImageUrl)
    )
  );
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    "@id": siteUrl(`/produto/${canonicalSlug}#product`),
    url,
    name,
    description: normalizeDescription(reviewedOrderDescription(product.slug, verifiedOrderCopy(product, productEditorialDescription(product.descriptionPt), inStock)))
      || reviewedCopy(product) || productMetaDescription(product),
    ...(images.length ? { image: images } : {}),
    brand: shouldDisplayProductBrand(product.brand.name) ? {
      "@type": "Brand",
      name: product.brand.name
    } : undefined,
    category: product.category.label,
    sku: product.mpn || singleListedSku(product)
      || (canonicalSlug === product.slug ? reviewedMerchantSku(product, packagePieces, packagePrice) : undefined),
    mpn: product.mpn || undefined,
    gtin: product.gtin || undefined,
    offers: {
      "@type": "Offer",
      url,
      priceCurrency: "BRL",
      price: (packagePrice / 100).toFixed(2),
      availability: inStock ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      itemCondition: "https://schema.org/NewCondition",
      hasMerchantReturnPolicy: {
        "@id": merchantReturnPolicyId()
      },
      seller: {
        "@id": siteUrl("/#store")
      }
    },
    additionalProperty: [
      { "@type": "PropertyValue", name: "Unidades por embalagem", value: String(packagePieces) },
      { "@type": "PropertyValue", name: matchedVolume?.netContent ? "Conteúdo líquido" : "Volume", value: volume },
      { "@type": "PropertyValue", name: "Acabamento", value: product.finish },
      ...(product.weightGrams ? [{ "@type": "PropertyValue", name: "Peso", value: `${product.weightGrams} g` }] : [])
    ].filter((item) => Boolean(item.value))
  };
}

export function productMetaDescription(product: CatalogProduct) {
  const consultationOnly = isProductStockConsultationRequired(product);
  const displayName = productDisplayName(product.name, product.brand.name);
  const nameIncludesBrand = displayName.toLocaleLowerCase("pt-BR").includes(product.brand.name.toLocaleLowerCase("pt-BR"));
  const productName = nameIncludesBrand || !shouldDisplayProductBrand(product.brand.name) ? displayName : `${displayName} da ${product.brand.name}`;
  const opening = `${productName} no atacado.`;
  const displayOpening = `${displayName} no atacado.`;
  const minimum = `Pedido mínimo ${siteConfig.wholesale.minimumOrderLabel}.`;

  const withPurchaseConditions = (details: string) => catalogMetaDescription([
    `${opening} ${details}`,
    `${displayOpening} ${details}`,
    `${displayName}. ${details}`
  ], details);

  if (requiresCatalogConfirmation(product)) {
    // These long names lost all product identity when the price was removed.
    if (product.slug === "amor-anjo-estojo-de-maquiagem-floral-am-kt003-rosa-variacoes-01-a-04" ||
        product.slug === "esfoliante-corporal-e-facial-coconut-misscare-by-miss-rose-230-g-mr083-c" ||
        product.slug === "lua-neve-kit-corretivo-liquido-e-lapis-corretivo-professional-2-em-1-ln05067-ded3bbea") {
      return withPurchaseConditions("Consulte preço e embalagem pelo WhatsApp.");
    }
    return withPurchaseConditions("Confirme estoque, preço e quantidade por embalagem pelo WhatsApp.");
  }

  const packagePieces = productWholesalePackagePieces(product);
  const packagePrice = productWholesalePackagePriceCents(product);
  if (consultationOnly || !packagePieces || !packagePrice) {
    if (consultationOnly || isSourceCatalogConsultationProduct(product)) {
      const priceLabel = sourceCatalogPriceLabel(product.wholesalePackage);
      const consult = consultationOnly ? "Estoque e embalagem" : "Embalagem e preço";
      return withPurchaseConditions(`${priceLabel}: ${money(product.priceCents)}. ${consult} via WhatsApp. ${minimum}`);
    }
    return withPurchaseConditions(`Embalagem e preço via WhatsApp. ${minimum}`);
  }

  const available = productOrderQuantityLimit(product) >= packagePieces;
  const stock = available ? "disponível para pedido" : "indisponível para pedido";
  const price = `${money(packagePrice)} por embalagem`;
  const reference = `aprox. ${money(catalogUnitPrice(product, packagePrice, packagePieces))}/un.`;
  const withReference = packagePieces > 1
    ? [`${opening} ${price} (${reference}), ${stock}. ${minimum}`]
    : [];
  const compactConditions = `${price}. ${available ? "Disponível para pedido" : "Indisponível para pedido"}. ${minimum}`;
  const referenceCode = product.mpn || singleListedSku(product);
  const brandPrefix = product.brand.name.trim() + " ";
  const shortName = displayName.toLowerCase().startsWith(brandPrefix.toLowerCase())
    ? displayName.slice(brandPrefix.length).trim() : "";
  const identified = referenceCode && displayName.includes(referenceCode)
    ? [`${shouldDisplayProductBrand(product.brand.name) ? product.brand.name + " " : ""}Ref. ${referenceCode}. ${compactConditions}`,
       `Ref. ${referenceCode}. ${compactConditions}`]
    : [];
  return catalogMetaDescription([
    ...withReference,
    `${opening} ${price}, ${stock}. ${minimum}`,
    `${displayOpening} ${price}, ${stock}. ${minimum}`,
    `${displayOpening} ${compactConditions}`,
    `${displayName}. ${compactConditions}`,
    ...(product.promotionEnabled ? [] : [
      ...(available ? [`${displayName}. ${price}. ${minimum}`] : []),
      ...identified,
      ...(available ? [
        `${displayName}. ${money(packagePrice)}/emb. ${minimum}`,
        ...(shortName ? [`${shortName}. ${money(packagePrice)}/emb. ${minimum}`] : [])
      ] : [])
    ])
  ], compactConditions);
}

export function categoryMetadataTitle(label: string, isAllCategory = false, page = 1) {
  const title = isAllCategory ? "Cosméticos no atacado para revenda" : `${label} no atacado para revenda`;
  return page > 1 ? `${title} - página ${page}` : title;
}

export function categoryIntroText(label: string, count: number, isAllCategory = false) {
  const productText = `${count} ${count === 1 ? "produto" : "produtos"}`;
  if (isAllCategory) {
    return normalizeDescription(
      `Cosméticos no atacado para revenda: ${productText} de maquiagem, skincare, perfumes, cabelos e acessórios com estoque sinalizado e atendimento para lojistas.`
    );
  }
  return normalizeDescription(
    `${label} no atacado para lojistas e revendedores: ${productText} por embalagem fechada, pedido mínimo ${siteConfig.wholesale.minimumOrderLabel} e suporte para montar reposição.`
  );
}

export function categoryMetaDescription(label: string, count: number, isAllCategory = false, page = 1) {
  const pageText = page > 1 ? `Página ${page}: ` : "";
  const minimum = siteConfig.wholesale.minimumOrderLabel;
  const products = `${count} ${count === 1 ? "produto" : "produtos"}`;
  const subject = isAllCategory ? "Cosméticos" : label;
  const current = isAllCategory
    ? `${pageText}cosméticos no atacado para revenda: ${products} por embalagem fechada, pedido mínimo ${minimum} e entrega no Brasil.`
    : `${pageText}${label} no atacado: ${products} para lojistas e revendedores, vendidos por embalagem fechada, pedido mínimo ${minimum} e entrega no Brasil.`;
  const conditions = `${products} por embalagem fechada. Pedido mínimo ${minimum}. Entrega no Brasil.`;
  return catalogMetaDescription([
    current,
    `${pageText}${subject} no atacado: ${conditions}`,
    `${pageText}${subject}: ${conditions}`
  ], `${pageText}${conditions}`);
}

export function storeSummaryForLlms(profile: StoreProfileView) {
  const pickup = siteConfig.pickupLocation;
  return {
    name: profile.storeName || siteConfig.name,
    description: siteConfig.description,
    address: `${pickup.name}, ${pickupAddressLine}, CEP ${pickup.postalCode}. ${pickup.note}`,
    whatsapp: publicPhone(profile.whatsapp) || "",
    email: publicEmail(profile.email) || ""
  };
}
