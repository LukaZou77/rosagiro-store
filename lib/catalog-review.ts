import consultationListings from "./consultation-status-photos.json";
import pending from "./pending-wholesale-references.json";
import { retiredProductRoutes } from "./catalog-redirects";

export const needsMinimumReview = (slug: string) => pending.minimumReview.includes(slug);

const historicalPhotoSlugs = [
  // No matching item in the current wholesale catalog. Leave other variants available.
  "blush-em-po-rosa-radiante-bobbi-rara-bb5178-5215",
  "corretivo-em-bastao-a-prova-d-agua-cocofleur-cf1063",
  "esponja-para-maquiagem-com-pote-decorado-lb02-42",
  "gloss-labial-shine-com-embalagem-de-pelucia-cocofleur-cf1179",
  "iluminador-compacto-de-coracao-com-pingente-cocofleur-cf1184",
  "lip-tint-com-tampa-rosa-labranche-la8116",
  "mascara-para-cilios-colossal-go-extreme-bobbi-rara-brb-189-315",
  "oleo-labial-duplo-com-pingente-de-morango-cocofleur-cf1153-02",
  "oleo-labial-lip-oil-brilho-bobbi-rara-brb-0492",
  "paleta-blush-e-iluminador-coracao-bobbi-rara-bb142",
  "paleta-de-sombras-de-quatro-tons-amor-anjo-6-g-am-ms055",
  "unhas-posticas-la-bella-lb08-01-1",
  "unhas-posticas-la-bella-lb08-02-1",
  "unhas-posticas-la-bella-lb08-04-1",
  "unhas-posticas-la-bella-lb08-04-2",
  "unhas-posticas-la-bella-lb08-05-01",
  "unhas-posticas-la-bella-lb08-05-02",
  "unhas-posticas-la-bella-lb08-06-1",
  "unhas-posticas-la-bella-lb08-07-01",
  "unhas-posticas-la-bella-lb08-08",
  "unhas-posticas-la-bella-lb08-09",
  "unhas-posticas-merrycolor-lb08-03-1",
  "unhas-posticas-merrycolor-lb08-03-2",
  // Current supplier catalog has no matching item for these 37 listings.
  "vivai-blush-luna-1227-1-1",
  "batom-liquido-matte-touch-pink21-cs6677",
  "po-compacto-amora-pink21-cs6948",
  "delineador-liquido-amora-pink21-cs7044",
  "lip-balm-magico-pink21-cs7085",
  "lipgloss-pinks-charm-pink21-cs7088",
  "lapis-labial-timeless-wonder-by-ruby-rose-hb-l6701",
  "bruma-stay-fix-efeito-glow-ruby-rose-hb341",
  "hold-morning-oleo-labial-sweet-honey-hl6282",
  "paleta-de-sombras-48-cores-miss-corina-i-003",
  "labranche-demaquilante-em-bastao-la1120",
  "labranche-face-palette-com-sombras-iluminador-blush-e-contorno-la2408",
  "labranche-base-matte-la7357",
  "mocoallure-gloss-labial-ice-cream-moc2663",
  "mocoallure-gloss-labial-ice-cream-fruit-cup-moc2677",
  "mocoallure-gloss-labial-watermelon-moc2757",
  "protetor-solar-aqua-fps-50-miss-corina-p-002",
  "sombra-e-iluminador-2-em-1-melu-rr-1086",
  "sarah-s-beauty-paleta-de-sombras-s6802",
  "sarah-s-beauty-paleta-de-sombras-s6806",
  "sarah-s-beauty-paleta-de-sombras-s6807",
  "sarah-s-beauty-paleta-de-maquiagem-com-blush-e-iluminador-s6822",
  "sarah-s-beauty-sombra-para-sobrancelha-s6827",
  "siyining-gloss-labial-com-chaveiro-de-laco-syp-lg181",
  "yoyo-maquiamor-corretivo-liquido-yyc-0125",
  "better-me-super-esfoliante-corporal-e-facial-com-colageno",
  "mascara-de-carvao-ativado-fecha-os-poros-matto-verde",
  "playboy-po-translucido-micronizado",
  "tonico-facial-ruby-skin-ruby-rose-hb-451",
  "blush-compacto-mineral-sunset-hudamoji-hdbc009",
  "hold-morning-oleo-labial-honey-com-chaveiro-de-girassol-hl6286",
  "labranche-base-em-bastao-la1505",
  "labranche-po-compacto-com-esponja-e-espelho-la2403-a",
  "mocoallure-gloss-labial-candy-cane-cherry-moc2763",
  "paleta-de-sombras-com-espelho-belle-angel-rb062",
  "gloss-labial-melu-rr-f8235-d6d7b5d3",
  "perfume-lattafa-yara-rosa-30-ml"
];

export function historicalPhotoNotice(slug: string) {
  if (slug === "paleta-de-sombras-de-quatro-tons-amor-anjo-6-g-am-ms055") {
    return "Confirme a disponibilidade e a embalagem pelo WhatsApp.";
  }
  return historicalPhotoSlugs.includes(slug)
    ? "O preço da foto é antigo. Confirme o valor e a embalagem pelo WhatsApp."
    : null;
}

// Explicit product holds after catalog review. A missing feed never triggers a hold.
export const catalogReviewSlugs = [
  "base-liquida-soft-matte-fenzza-fz35038",
  "base-liquida-soft-matte-fenzza-fz35038-a",
  "base-liquida-full-cover-febella-bb50410",
  "base-liquida-full-cover-febella-bb50410-01",
  // Pending an exact current catalog match or confirmation of the sales pack.
  "base-facial-soft-matte-pink21-cs5673",
  "base-facial-super-matte-pink21-cs6430",
  "base-matte-amora-pink21-cs6942",
  // Blue cleanser: no current supplier price. Suppress stale quotes on old carts too.
  "ativador-facial-de-limpeza-hidratante-dermachem-7908346902039",
  // WhatsApp only until the HB86231 lot and AL7703 availability are confirmed.
  "discoteen-batom-no-stress-hb86231",
  "alleva-primer-facial-matte-al7703",
  // Three disputed pack quotes. Keep their stored prices.
  "corretivo-em-bastao-toque-special-ts02011",
  "gloss-labial-bobbi-rara-pompom-coracao-brb-406",
  "bruma-fixadora-bfr-00225",
  // Pending confirmation of pack quantities, shade assortment or conflicting prices.
  "po-compacto-toque-special-ts01132b",
  "base-de-maquiagem-em-po-dalla-vegano-dl0206",
  "batom-liquido-matte-hidra-vivai-3399-1-1",
  "batom-liquido-long-last-safira-7898679310468-01",
  // Supplier marks these individual references unavailable. Keep sibling variants orderable.
  "alleva-deo-colonia-coconut-candy-al5105",
  "alleva-hidratante-corpo-e-rosto-fresh-vanilla-al7301",
  "alleva-manteiga-hidratante-corporal-bloom-fantasy-al7604",
  "face-beautifull-locao-adstringente-com-acido-salicilico-fb387-u",
  "face-beautifull-tonico-facial-fb390-u",
  "super-poderes-condicionador-clsp01",
  "super-poderes-shampoo-detox-sdsp01",
  "wike-make-skin-douce-cream-espuma-de-limpeza-cookie-wm0054-b-3c9bf51e",
  ...pending.unconfirmedPacks,
  ...pending.missingReferences,
  ...pending.minimumReview,
  ...pending.identityReview,
  ...pending.quoteReview,
  ...pending.traceReview,
  // Sales pack and manufacturer display differ. Confirm both Balm Creamy Mel listings.
  "balm-creamy-mel-vivai-3359-1-1",
  "balm-creamy-mel-vivai-335911",
  // Resolve the supplier reference and the number of kits before reopening these listings.
  "kit-de-duas-esponjas-para-maquiagem-la-bella",
  "amor-anjo-po-de-banana-8aeeca01",
  // Conflicting references, quantities, prices or mandatory shade selection.
  "corretivo-liquido-matte-amar-make-6019-02",
  "base-e-corretivo-liquido-amor-anjo-2-em-1-skin-evolution-am-mc015",
  "bobbi-rara-lip-oil-lapis-labial-brb-048164",
  "iluminador-po-de-fada-bobbi-rara-bnn-004-150",
  "paleta-de-sombras-bobbi-rara-bb5185",
  "iluminador-liquido-febella-ilu50113",
  "caneta-delineadora-ruby-rose-game-on-hb-2201",
  "brilho-labial-roll-on-fadarinas-safira-7898451962069-02",
  ...historicalPhotoSlugs,
  ...retiredProductRoutes.map((entry) => entry.from)
];

const heldSlugs = new Set(catalogReviewSlugs);

// These inquiry-only listings had supplier quotes in both copy and photos.
// Use the same scope for all public surfaces and release the mask when status changes.
const quoteReviewSlugs = new Set(consultationListings);

export function requiresCatalogConfirmation(product: {
  baseBoxPieces?: number | null;
  baseBoxPriceCents?: number | null;
  priceCents?: number | null;
  wholesalePackage?: string | null;
  slug?: string;
  stockStatus?: string | null;
  promotionEnabled?: boolean | null;
  promotionPackagePriceCents?: number | null;
}) {
  if (!product.slug) return false;
  if (heldSlugs.has(product.slug)) return true;
  // Do not offer a stale sales box while the product cache catches up with the supplier correction.
  if (product.baseBoxPieces === 24 && (
    (product.slug === "lip-balm-chaveiro-bobbi-rara-brb-127-138" && product.baseBoxPriceCents === 11520) ||
    (product.slug === "tinta-de-cabelo-neon-temporary-yoyomaquiamor-yyc-0065" && product.baseBoxPriceCents === 15600) ||
    (product.slug === "toque-special-esfoliante-corporal-e-facial-morango-ts5501003-bmq0002" && product.baseBoxPriceCents === 20400)
  )) return true;
  // Older cached rows and the supplier label still say 24 for this 12-piece display.
  if (product.slug === "lip-gloss-com-chaveiro-sarah-s-beauty-s6733") {
    return product.baseBoxPieces !== 12 || product.baseBoxPriceCents !== 12600 ||
      product.priceCents !== 1050 || product.wholesalePackage !== "Caixa com 12 unidades: R$ 126,00.";
  }
  return product.stockStatus === "Sob consulta" && !product.promotionEnabled &&
    product.promotionPackagePriceCents == null && quoteReviewSlugs.has(product.slug);
}

// Another shade assortment, not a replacement SKU or a canonical alias.
type AmoraListing = { slug: string; mpn: string | null; active: boolean };

export async function amoraShadeLink(
  source: AmoraListing,
  lookup: (slug: string) => Promise<AmoraListing | null>
) {
  if (!source.active || source.slug !== "base-matte-amora-pink21-cs6942" || source.mpn !== "CS6942") return null;
  const targetSlug = "base-matte-amora-pink21-cs6943";
  const target = await lookup(targetSlug);
  if (!target?.active || target.slug !== targetSlug || target.mpn !== "CS6943") return null;
  return `/produto/${targetSlug}`;
}

// Leave later editorial updates intact, including any new consultation terms.
const reopenedDescriptions = new Map([
  ["alinhador-anti-frizz-wax-stick-pink21-cs7129", "Alinhador anti-frizz Wax Stick PINK21 CS7129."],
  ["aozy-gloss-labial-sweet-life-al211", "Gloss labial Sweet Life AOZY, modelo AL211."],
  ["base-hidratante-pink-tint-pink21-cs6374", "Base hidratante Pink Tint PINK21 CS6374."],
  ["base-liquida-soft-blend-miss-corina-d-004", "Base líquida Soft Blend Miss Corina D-004."],
  ["agua-termal-fresh-mist-hudamoji-hdbc011", "Água termal Fresh Mist Hudamoji HDBC011."],
  ["hon-gloss-labial-banana-split-com-chaveiro-lp-014", "Gloss labial Banana Split com chaveiro HON, modelo LP-014."],
  ["kaliya-beauty-gloss-labial-ice-cream-77066", "Gloss labial Ice Cream Kaliya Beauty, modelo 77066."],
  ["sarah-s-beauty-kit-gloss-e-batom-matte-s8386", "Kit gloss e batom matte Sarah's Beauty, modelo S8386."],
  ["sombra-flor-protetor-labial-de-manteiga-de-cacau", "Protetor labial de manteiga de cacau Sombra Flor."],
  ["vivai-balm-labial-bloomy-3426-1-1", "Balm labial Bloomy ViVai, modelo 3426.1.1."],
  ["yoyo-maquiamor-base-liquida-yyc-0169-a", "Base líquida Yoyo Maquiamor, modelo YYC-0169-A."],
]);

export function reviewedOrderDescription(slug: string, description: string) {
  const original = reopenedDescriptions.get(slug);
  return original && !requiresCatalogConfirmation({ slug }) && description === original + " Disponibilidade sob consulta."
    ? original
    : description;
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
// The Cherry offer should not show the unrelated watermelon, passion fruit and strawberry sheet.
export function reviewedFragranceGallery(slug: string, gallery: string[]) {
  if (slug !== "body-splash-melancia-morango-maracuja-7908346904040") return gallery;
  const otherScents = "/products/body-splash-melancia-morango-maracuja-7908346904040/package-clean-7908346904040.jpg";
  return gallery.filter(src => !src.split(/[?#]/, 1)[0].endsWith(otherScents));
}

export function reviewedProductDetail(slug: string, gallery: string[], description: string) {
  gallery = reviewedFragranceGallery(slug, gallery);
  // Keep confirmed product details while a disputed supplier code or pack count is on hold.
  if (slug === "kit-de-duas-esponjas-para-maquiagem-la-bella" && requiresCatalogConfirmation({ slug }) &&
      description === "Unidade de venda: kit. LB02-31-1: Duas esponjas triangulares com fita para apoio dos dedos, em embalagem individual. LB02-31-4: Duas esponjas com fita para apoio dos dedos, uma redonda e outra triangular. LB02-31-3: Duas esponjas com formato de coração e fita para apoio dos dedos. LB02-31-2: Duas esponjas redondas com fita para apoio dos dedos. Pacote com 12 kits. Cores e disponibilidade a confirmar com o atendimento.") {
    return { gallery, description: "Cada kit La Bella contém duas esponjas com fita para os dedos. As fotos mostram os modelos LB02-31-1, LB02-31-2, LB02-31-3 e LB02-31-4. Informe o modelo pelo WhatsApp para confirmar a quantidade de kits por pacote e a cotação." };
  }
  if (slug === "amor-anjo-po-de-banana-8aeeca01" && requiresCatalogConfirmation({ slug }) &&
      description === "13 g Caixa master: 96 unidades; preço da caixa master sob consulta. Referência do fabricante sob consulta: cabeçalho AM-PA001 e expositor AM-PT001.") {
    return { gallery, description: "O Pó de Banana da Amor Anjo vem em pote amarelo de 13 g. Confirme pelo WhatsApp a referência da embalagem, a quantidade e a cotação atual." };
  }
  // The supplier has stopped offering this variant. The old case quote must not appear in the description.
  if (slug === "wike-make-skin-douce-cream-espuma-de-limpeza-cookie-wm0054-b-3c9bf51e" && requiresCatalogConfirmation({ slug }) &&
      description === "Espuma de limpeza para rosto e corpo; embalagem com válvula pump. Caixa master com 48 peças; valor R$ 282,72 preservado literalmente, sem correção aritmética.") {
    return { gallery, description: "Espuma de limpeza para rosto e corpo; embalagem com válvula pump." };
  }
  if (slug === "agua-micelar-dermachem-acido-salicilico-7908346903548") {
    const mismatch = "/products/agua-micelar-dermachem-acido-salicilico-7908346903548/package-clean-7908346903548.jpg";
    return { gallery: gallery.filter((src) => !src.split(/[?#]/, 1)[0].endsWith(mismatch)), description };
  }
  // Suppress superseded supplier quotes embedded in a held listing's editorial text.
  if (heldSlugs.has(slug) && (pending.unconfirmedPacks.includes(slug) || pending.missingReferences.includes(slug))) {
    return { gallery, description: description
      .replace(/\s*Caixa master: \d+ pe[cç]as; valor da caixa master: R\$ [\d.,]+\.?$/iu, "")
      .replace(/^Preço unitário: [\d.,]+;\s*/u, "").trim() };
  }
  const correction = detailCorrections.get(slug);
  if (!correction) return { gallery, description: reviewedOrderDescription(slug, description) };
  return {
    gallery: gallery.filter((src) => !src.split(/[?#]/, 1)[0].endsWith(correction.photo)),
    description: description.replace(correction.before, correction.after).trim()
  };
}

// Display only. Retain the original wholesale fields for pricing and ordering.
const packageLabelSlugs = new Set([
  "amor-anjo-kit-lip-gloss-e-balm-labial-com-chaveiro-de-laco-am-mf043",
  "amor-anjo-serum-labial-nutritivo-speedy-am-mf044",
  "balm-labial-melancia-vivai-3460-1-1",
  "balsamo-labial-com-tampa-decorada-amor-anjo-am-mf027a",
  "balsamo-labial-kiss-me-com-pingente-de-coracao-cocofleur-cf1061",
  "balsamo-labial-lip-balm-glam-bobbi-rara-brb-465",
  "base-em-po-compacto-bobbi-rara-bb5157-5201",
  "base-facial-cobertura-leve-lua-neve-ln09100",
  "base-facial-omg-pink21-cs6642",
  "base-liquida-base-gloss-sarah-s-beauty-s6929",
  "base-liquida-com-tampa-azul-sarah-s-beauty-s8367",
  "base-liquida-matte-5-tons-belle-angel-30-ml-b110-2",
  "base-liquida-matte-toque-special-ts01046",
  "base-liquida-matte-una-fenzza-25-ml-be07",
  "base-liquida-matte-viv-sortimento-1-vivai-1090-1-1",
  "base-liquida-miracle-touch-lua-neve-ln02002a",
  "base-matte-amora-pink21-cs6943",
  "base-matte-colors-pink21-cs6434",
  "base-matte-pink-shock-pink21-cs7078"
]);

export function reviewedWholesaleText(
  product: { slug: string; wholesalePackage: string | null },
  packagePieces?: number | null,
  packagePriceCents?: number | null
) {
  if (requiresCatalogConfirmation(product)) return "Confirme o preço e a quantidade por embalagem pelo WhatsApp.";
  if (product.slug === "base-liquida-matte-yoyo-maquiamor-yya-a25" &&
    product.wholesalePackage?.trim() === "Unidade de venda: unidade. Caixa com 36 unidades: R$ 180,00.") {
    return "Venda somente por embalagem fechada. O preço por unidade é apenas uma referência.";
  }
  if (packageLabelSlugs.has(product.slug) && packagePieces && packagePieces > 1 && packagePriceCents && packagePriceCents > 0) {
    const text = product.wholesalePackage?.trim() ?? "";
    const label = /^Unidade de venda: unidade\. (Caixa(?: com|:) (\d+) unidades(?::|; preço da embalagem) R\$ ([\d.]+,\d{2})\.)$/u.exec(text);
    if (label && Number(label[2]) === packagePieces && Number(label[3].replace(/[.,]/g, "")) === packagePriceCents) {
      return "Venda somente por embalagem fechada. " + label[1];
    }
  }
  return product.wholesalePackage;
}

// The catalog quotes the unit price and minimum, but gives no count per box.
export function verifiedInquiryPrice(product: { slug: string; priceCents: number }) {
  return product.slug === "yoyo-maquiamor-fixador-de-maquiagem-yoyo-fix" &&
    product.priceCents === 850 && requiresCatalogConfirmation(product) ? product.priceCents : null;
}
