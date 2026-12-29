import { requiresCatalogConfirmation } from "./catalog-review";
import photos from "./consultation-photos.json";

// Storefront projection only. Supplier photo references used for verification,
// inventory and historical orders must remain the original database values.
type Listing = { slug: string; stockStatus?: string | null; promotionEnabled?: boolean; promotionPackagePriceCents?: number | null };
const reviewedArtwork = new Set([
  "alleva-body-splash-shimmer-rose-essence-al5052",
  "alleva-geleia-hidratante-corporal-bloom-fantasy-al7504",
  "alleva-hidratante-corpo-e-rosto-bloom-fantasy-al7304",
  "alleva-hidratante-corpo-e-rosto-rose-essence-al7303",
  "alleva-serum-facial-blend-de-vitaminas-10-em-1-al7006",
  "amor-anjo-estojo-de-maquiagem-floral-am-kt003-rosa-variacoes-01-a-04",
  "batom-soft-matte-barbie-com-chaveiro-porta-batom-fenzza-bar014",
  "belle-angel-body-splash-ameixa-negra-bk1654",
  "belle-angel-body-splash-baunilha-cremosa-bk1651",
  "belle-angel-body-splash-maracuja-fresh-bk1653",
  "belle-angel-body-splash-rosa-delicada-bk1652",
  "belle-angel-hair-body-mist-ameixa-negra-bk1658",
  "belle-angel-hair-body-mist-maracuja-fresh-bk1657",
  "belle-angel-locao-hidratante-ameixa-negra-bk1666",
  "belle-angel-locao-hidratante-baunilha-cremosa-bk1663",
  "belle-angel-locao-hidratante-doce-morango-bk1686",
  "belle-angel-locao-hidratante-maracuja-fresh-bk1665",
  "belle-angel-locao-hidratante-rosa-delicada-bk1664",
  "belle-angel-sabonete-facial-ameixa-negra-bk1662",
  "belle-angel-sabonete-facial-baunilha-cremosa-bk1659",
  "belle-angel-sabonete-facial-maracuja-fresh-bk1661",
  "body-splash-barbie-by-nath-araujo-fenzza-bar030",
  "clive-dorris-perfume-yara-embalagem-amarela-l6118-2",
  "creme-corporal-desodorante-body-juice-melancia-dermachem-100g",
  "creme-hidratante-corporal-dermachem-de-melancia-7908346903906",
  "dermachem-creme-corporal-desodorante-body-djuce-morango-fbf85c34",
  "dermachem-esfoliante-corporal-body-djuce-morango-3b7f5919",
  "dermachem-gel-esfoliante-facial-de-rosa-mosqueta-para-pele-sensivel-e-extrasseca-749a6c65",
  "dermachem-sabonete-de-banho-body-djuce-morango-859e88cf",
  "esfoliante-corporal-body-juice-melancia-dermachem-100g",
  "esfoliante-corporal-body-juice-morango-dermachem-100g",
  "esfoliante-corporal-dermachem-body-juice-melancia-7908346903944",
  "febella-mousse-de-limpeza-facial-bakery-glow-sorvete-de-morango-fbmf0002",
  "fenzza-agua-termal-fz50004",
  "fenzza-esfoliante-corporal-monster-high-mon003",
  "fenzza-lenco-umedecido-aveia-e-mel-fz50029",
  "fenzza-lenco-umedecido-capilove-fz53013",
  "fenzza-lenco-umedecido-pride-fz50022",
  "fenzza-maleta-femme-com-kit-de-maquiagem-fz60007",
  "fenzza-maleta-onca-com-kit-de-maquiagem-fz60004",
  "fenzza-maleta-rosa-com-kit-de-maquiagem-fz60005-sc",
  "fixador-de-maquiagem-fix-power-em-aerossol-yvisy-150-ml-85-g-vs2507",
  "forever-you-lip-honey-gloss-labial-mel-fy004",
  "gel-argila-negra-gel-facial-7908346900004",
  "gel-esfoliante-com-pedras-vulcanicas-dermachem-make-out-7908346900998",
  "gel-esfoliante-dermachem-rosa-mosqueta-7908346900691",
  "gel-esfoliante-facial-com-pedras-vulcanicas-dermachem-make-out",
  "gel-esfoliante-facial-rosa-mosqueta-dermachem-100g",
  "gel-facial-dermachem-peel-off-pepino-e-argila-verde-7908346900035",
  "gel-rosa-mosqueta-para-pele-sensivel-e-extrasseca-dermachem-100g",
  "geleia-hidratante-corporal-misscare-by-miss-rose-200-g",
  "griffity-sabonete-facial-espuma-chicletinho-923902ee",
  "griffity-sabonete-facial-mousse-micelar-carvao-ativado-mp40",
  "griffity-sabonete-facial-mousse-micelar-matte-mp10",
  "griffity-sabonete-facial-mousse-micelar-melancia-mp90",
  "griffity-sabonete-facial-mousse-micelar-morango-mp70",
  "griffity-sabonete-facial-mousse-micelar-uva-mp80",
  "karseell-mascara-capilar-maca-power-collagen-37525e12",
  "kit-de-maquiagem-amor-anjo-am-ms045",
  "lenco-demaquilante-choco-wipe-fenzza-fz50030",
  "lenco-demaquilante-lilo-stitch-fenzza-dis139",
  "lenco-gelato-magia-das-cores-fenzza-fz50019",
  "lenco-gelato-uvinha-fenzza-fz50017",
  "lovely-by-face-beautifull-hidratante-labial-lovely-pitaya-fb544",
  "mascara-facial-de-argila-branca-safira-skin-care-line-7898451968252",
  "mascara-facial-peel-off-argila-negra-dermachem",
  "mascara-facial-peel-off-pepino-e-argila-verde-dermachem",
  "misscare-by-miss-rose-body-splash-forca-do-leao-mr150-2a0167e4",
  "phallebeauty-sabonete-facial-antioleosidade-ph0567",
  "phallebeauty-sabonete-facial-oleo-de-rosa-mosqueta-ph0175",
  "phallebeauty-sabonete-facial-skin-comfort-ph0174",
  "phallebeauty-sabonete-micelar-make-on-off-ph020",
  "pink-21-bruma-facial-com-vitamina-c-pk102",
  "pink-21-corretivo-luminous-cs2361",
  "pink-21-geleia-esfoliante-amora-pk1025",
  "pink-21-mousse-hidratante-amora-girl-pk1031",
  "ruby-rose-batom-satin-besties-hb-l6002-bs10-a-bs60",
  "sabonete-de-banho-body-juice-melancia-dermachem-100ml",
  "sabonete-de-banho-body-juice-morango-dermachem-100ml",
  "sabonete-demaquilante-dermachem-make-out-7908346900974",
  "sabonete-facial-demaquilante-make-out-dermachem",
  "sabonete-liquido-facial-stitch-fenzza-100-ml-dis195",
  "sabonete-liquido-lovely-maracuja-camomila-face-beautiful-fb483-u",
  "safira-argila-branca-68252",
  "safira-argila-preta-com-carvao-ativado-68238",
  "safira-argila-verde-68245",
  "safira-argila-vitamina-c-68221",
  "safira-safi-book-meu-diario-de-maquiagem-medium-65992",
  "spray-fixador-de-maquiagem-faces-fenzza-150-ml-fz50044",
  "spray-fixador-de-maquiagem-fix-and-go-fenzza-fz53041",
  "wike-make-by-miss-rose-bruma-matte-entregou-tudoo-wm0038-46d4eec7",
  "yoyo-maquiamor-paleta-de-sombras-yy-bx012-b"
]);
const bySource = new Map(photos.map(row => [row.src, row]));

// The current HB-704 references show a different highlighter. Keep replacement photos eligible.
const mismatchedPhotos = new Set([
  "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/mascara-facial-de-tecido-ruby-skin-ruby-rose-hb-704/sku-01-hb_704.jpg",
  "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/mascara-facial-de-tecido-ruby-skin-ruby-rose-hb-704/sku-02-hb_704.jpg",
  "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/mascara-facial-de-tecido-ruby-skin-ruby-rose-hb-704/package-hb_704.jpg",
]);

// The secondary photo belongs to another model. Never hide a replacement or a sibling listing.
const unrelatedPackaging = new Map<string, string>([
  ["primer-facial-amor-anjo-202503-115b", "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/primer-facial-amor-anjo-202503-115b/package-202503_115b.jpg"],
  ["gloss-sos-bocao-colors-volume-labial-vivai-310011-06", "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/gloss-sos-bocao-colors-volume-labial-vivai-310011-06/package-clean-310011.jpg"],
  ["iluminador-liquido-splash-ilume-vivai-124911-02", "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/iluminador-liquido-splash-ilume-vivai-124911-02/package-clean-124911.jpg"],
  ["mascara-de-cilios-eyelashes-vivai-222811", "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/mascara-de-cilios-eyelashes-vivai-222811/package-clean-222811.jpg"],
  ["mascara-de-cilios-mask-bordo-vivai-223111", "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/mascara-de-cilios-mask-bordo-vivai-223111/package-clean-223111.jpg"],
  ["mascara-de-cilios-viv-222311", "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/mascara-de-cilios-viv-222311/package-clean-222311.jpg"]
]);

export function storefrontPhoto(product: Listing, src: string) {
  if (unrelatedPackaging.get(product.slug) === src && !product.promotionEnabled &&
      product.promotionPackagePriceCents == null && requiresCatalogConfirmation(product)) return "";
  if (product.slug === "mascara-facial-de-tecido-ruby-skin-ruby-rose-hb-704" &&
      !product.promotionEnabled && product.promotionPackagePriceCents == null &&
      mismatchedPhotos.has(src) && requiresCatalogConfirmation(product)) return "";
  const row = bySource.get(src);
  if (!row || product.promotionEnabled || product.promotionPackagePriceCents != null ||
      !row.slugs.includes(product.slug)) return src;
  // A verified selling price can supersede an old quote printed on the same artwork.
  if (!requiresCatalogConfirmation(product) && !reviewedArtwork.has(product.slug)) return src;
  return "/catalog/consulta/" + row.key;
}

export function storefrontGallery(product: Listing, images: string[]) {
  return images.map(src => storefrontPhoto(product, src)).filter(Boolean);
}
