import fiveLots from "./verified-five-lots.json";
import saleUnits from "./verified-sale-lots.json";

const verifiedLots = new Map(Object.entries(saleUnits));

// A store sales lot does not establish the manufacturer's pack size.
// Match only the reviewed listings at their approved quantity and total (in cents).
const singleFiveLots = new Map<string, number>([
  ["body-splash-melancia-morango-maracuja-7908346900608", 3500],
  ["body-splash-melancia-morango-maracuja-7908346904019", 4750],
  ["gel-argila-rosa-mosqueta-7908346900028", 3250],
  ["gel-argila-rosa-mosqueta-7908346900660", 3250],
  ["gel-argila-rosa-mosqueta-7908346900721-rev002", 3250]
]);

export function isSingleFiveLot(slug: string, pieces: number | null, total: number | null) {
  return pieces === 5 && total !== null && singleFiveLots.get(slug) === total;
}

const salesLots = new Map<string, readonly [number, number]>([
  ...Array.from(singleFiveLots, ([slug, price]) => [slug, [5, price]] as const),
  ["cleansing-oil-make-melt-by-natalia-beauty-ruby-rose-hb-s3000", [6, 22980]],
  ["macrilan-dupla-de-esponjas-para-maquiagem-ep21", [36, 20880]],
  ["macrilan-esponja-gota-chanfrada-para-maquiagem-ep10", [36, 19080]],
  ["macrilan-esponja-gota-chanfrada-para-maquiagem-ep23", [36, 19080]],
  ["macrilan-esponja-gota-para-maquiagem-ep08", [36, 19080]],
  ["macrilan-esponja-gota-para-maquiagem-ep09", [36, 19080]],
  ["macrilan-esponja-individual-redonda-para-maquiagem-ej1-14", [36, 13680]],
  ["macrilan-kit-com-5-mini-esponjas-de-maquiagem-ep22", [36, 30960]],
  ...Object.entries(fiveLots).map(([slug, total]) => [slug, [5, total]] as const),
  ["alleva-body-splash-coconut-candy-al5006", [5, 4250]],
  ["alleva-body-splash-love-mist-al5007", [5, 4250]],
  ["body-splash-face-beautiful-bella-100ml-7908353616363", [5, 3100]],
  ["isis-mousse-de-limpeza-facial-acido-hialuronico-is104", [12, 10680]],
  ["amor-anjo-kit-de-lip-gloss-popfruit-am-kt011", [6, 12000]],
  ["batom-soft-matte-barbie-com-chaveiro-porta-batom-fenzza-bar014", [12, 33120]],
  ["body-splash-barbie-by-nath-araujo-fenzza-bar030", [12, 14520]],
  ["body-splash-oceanic-dubai-toque-special-200-ml-ts5510058", [5, 4000]],
  ["body-splash-onix-dubai-toque-special-200-ml-ts5510059", [5, 4500]],
  ["body-splash-tropical-dubai-toque-special-200-ml-ts5510055", [5, 4500]],
  ["creme-hidratante-corporal-em-pote-rosa-miss-corina-n-001", [5, 15000]],
  ["fixador-de-maquiagem-fix-power-em-aerossol-yvisy-150-ml-85-g-vs2507", [12, 10200]],
  ["fixador-de-maquiagem-fix-power-toque-special-150-ml-fix-ts", [5, 4250]],
  ["geleia-hidratante-corporal-misscare-by-miss-rose-200-g", [12, 8760]],
  ["la-bella-pinca-para-sobrancelhas-cabo-decorado-lb05-01-01", [5, 10500]],
  ["lencos-demaquilantes-antioleosidade-alleva-al8101", [5, 2500]],
  ["lencos-demaquilantes-com-acido-hialuronico-alleva-al8100", [5, 2500]],
  ["lencos-demaquilantes-com-blend-de-vitaminas-alleva-al8102", [5, 2500]],
  ["lencos-demaquilantes-com-carvao-ativado-alleva-al8103", [5, 2500]],
  ["lencos-demaquilantes-com-rosa-mosqueta-alleva-al8106", [5, 2500]],
  ["lencos-demaquilantes-com-vitamina-c-alleva-al8107", [5, 2500]],
  ["mascara-capilar-phalle-hair-3-minutos-milagrosos-phallebeauty-50-g-ph0912", [5, 3600]],
  ["mousse-de-limpeza-facial-com-colageno-alleva-150-ml-al0803", [5, 3750]],
  ["paleta-de-sombras-aloha-com-18-cores-e-espelho-eye-18024", [5, 9500]],
  ["paleta-de-sombras-com-5-cores-e-estojo-rosa-ilustrado-qy-004", [5, 4000]],
  ["paleta-de-sombras-com-9-cores-e-espelho-estojo-ilustrado-eye-0931", [5, 5250]],
  ["paleta-de-sombras-give-me-gourmet-com-9-cores-e-espelho-yy-7777", [5, 5250]],
  ["paleta-de-sombras-lovely-com-18-cores-e-espelho-eye-18003", [5, 9500]],
  ["perfume-asad-bourbon-lattafa-30-ml", [5, 13000]],
  ["perfume-asad-lattafa-50-ml", [5, 20000]],
  ["perfume-yara-moi-lattafa-30-ml", [5, 13000]],
  ["perfume-yara-rosa-lattafa-100-ml", [5, 37500]],
  ["sabonete-liquido-facial-stitch-fenzza-100-ml-dis195", [12, 8280]],
  ["serum-efervescente-fizz-bubble-acido-hialuronico-alleva-al7043", [5, 4250]],
  ["serum-efervescente-fizz-bubble-coenzima-q10-alleva-al7041", [5, 4250]],
  ["serum-efervescente-fizz-bubble-niacinamida-alleva-al7042", [5, 4250]],
  ["serum-efervescente-fizz-bubble-rosa-mosqueta-alleva-al7040", [5, 4250]]
]);

// The catalog unit prefix drives the reference price. Display the actual sales terms.
const mermaidKit = "cosmetic-set-maleta-sereia-love-rain-lr91198";

const singleKits = new Set([mermaidKit,
  "cosmetic-set-maleta-princesa-love-rain-lr91136",
  "cosmetic-set-maleta-raposa-love-rain-lr91195",
  "cosmetic-set-strawberry-dream-love-rain-lr91169"
]);

export function isKitDisplay(slug: string | undefined, packagePieces: number | null | undefined) {
  return (slug === "lip-balm-chaveiro-bobbi-rara-brb-127-138" && packagePieces === 12) ||
    (packagePieces === 6 && !!slug && /^estojo-de-maquiagem-amor-anjo-am-kt004(?:#ref-am-kt004-0[14])?$/.test(slug)) ||
    (packagePieces === 12 && !!slug && /^kit-de-maquiagem-amor-anjo-am-ms045(?:#ref-am-ms045-0[12])?$/.test(slug));
}

export function cartContentsLabel(slug: string | undefined, quantity: number, packagePieces?: number | null) {
  if (isKitDisplay(slug, packagePieces) || (slug && singleKits.has(slug) && packagePieces === 1)) return `${quantity} ${quantity === 1 ? "kit" : "kits"}`;
  return `${quantity} unidades`;
}

const reviewedPacks = new Map<string, readonly [number, number]>([
  [mermaidKit, [1, 25800]],
  ["cosmetic-set-maleta-princesa-love-rain-lr91136", [1, 26800]],
  ["cosmetic-set-maleta-raposa-love-rain-lr91195", [1, 28800]],
  ["cosmetic-set-strawberry-dream-love-rain-lr91169", [1, 2450]],
  ["fenzza-fixador-de-maquiagem-fix-make-fz50005", [24, 25920]],
  ["lua-neve-gelatina-capilar-melancia-ln5502039", [12, 8280]],
  ["lua-neve-gelatina-capilar-rosa-mosqueta-ln5502038", [12, 8280]],
  ["lua-neve-gelatina-capilar-tutti-frutti-ln5502040", [12, 8280]],
  ["paleta-de-sombras-love-em-formato-de-coracao-yoyo-maquiamor-yy-bx009", [12, 57600]],
  ["hudamoji-po-compacto-e-po-solto-hdpodp001", [12, 15120]],
  ["maleta-de-maquiagem-com-duas-camadas-love-rain-lr-2505", [1, 4800]],
  ["maleta-de-maquiagem-com-gavetas-love-rain-lr-2509", [1, 19800]],
  ["maleta-de-maquiagem-kit-beauty-amor-anjo-am-kt013", [1, 10600]],
  ["fixador-de-maquiagem-lua-neve-150-ml-ln880001", [24, 20400]],
  ["labranche-paleta-facial-flawless-com-sombras-iluminador-blush-contorno-e-pinceis-la2266", [12, 25200]],
  ["oleo-corporal-ameixa-lua-neve-100-ml-ln5501041", [48, 43200]],
  ["oleo-corporal-amendoas-lua-neve-100-ml-ln5501039", [48, 43200]],
  ["oleo-corporal-rosa-mosqueta-lua-neve-100-ml-ln5501038", [48, 43200]],
  ["oleo-corporal-semente-de-uva-lua-neve-100-ml-ln5501040", [48, 43200]]
]);

export function salesTermsForDisplay(slug: string, text: string | null, pieces: number | null, cents: number | null) {
  const lot = verifiedLots.get(slug);
  if (lot && lot[0] === pieces && lot[1] === cents && text) {
    return text.replace(/^(?:Caixa|Embalagem fechada) com /u, "Lote com ");
  }
  const terms = salesLots.get(slug) ?? reviewedPacks.get(slug);
  if (!terms || terms[0] !== pieces || terms[1] !== cents || !text) return text;
  return text.replace(/^Unidade de venda: (?:unidade|kit|cartela|maleta|embalagem de lenços)\. (?=(?:Lote|Embalagem) com )/u, "");
}

export function isStoreSalesLot(line: {
  slug: string;
  packagePieces: number | null;
  packagePriceCents: number | null;
}) {
  const terms = salesLots.get(line.slug) ?? verifiedLots.get(line.slug);
  return !!terms && terms[0] === line.packagePieces && terms[1] === line.packagePriceCents;
}

export function hasStoreSalesLot(products: ReadonlyArray<{
  slug: string;
  baseBoxPieces?: number | null;
  baseBoxPriceCents?: number | null;
  promotionEnabled?: boolean;
}>) {
  return products.some(product => !product.promotionEnabled && isStoreSalesLot({
    slug: product.slug,
    packagePieces: product.baseBoxPieces ?? null,
    packagePriceCents: product.baseBoxPriceCents ?? null
  }));
}

// Only the reviewed five-piece selectors use this namespace. Eusou is sold in pots.
export function referenceQuantityUnit(key: string) {
  return singleFiveLots.has(key) || /#ref-rg5-[0-9a-f]{8}$/.test(key) ||
    /^serum-facial-melu-by-ruby-rose-rr-4000#ref-rr-4000-[123]$/.test(key) ? "unidades" : "potes";
}

export const salesLotNote = "Venda por lote completo, sem escolha de cores ou versões.";
