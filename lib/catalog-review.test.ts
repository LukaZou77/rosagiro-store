import pending from "./pending-wholesale-references.json";
import assert from "node:assert/strict";
import test from "node:test";
import { verifiedInquiryPrice, amoraShadeLink, catalogReviewSlugs, historicalPhotoNotice, requiresCatalogConfirmation, reviewedProductDetail, reviewedWholesaleText } from "./catalog-review";
import { productShortStockLabel, productStockTone } from "./product-conversion";
import { productCardPricing, productWholesaleLineTotalCents, productWholesaleOrderQuantityLimit } from "./product-wholesale";
import { isProductStockConsultationRequired } from "./source-catalog-product";
import { buildCartWhatsAppHref, buildProductWhatsAppHref } from "./whatsapp";
import { productJsonLd, productMetaDescription } from "./seo";
import { replacementForBarcode } from "./catalog-redirects";

const yya = "base-liquida-matte-yoyo-maquiamor-yya-a25";
const amora = { slug: "base-matte-amora-pink21-cs6942", mpn: "CS6942", active: true };
const otherTones = { slug: "base-matte-amora-pink21-cs6943", mpn: "CS6943", active: true };

test("only CS6942 recommends CS6943, with separate sales conditions and no reverse link", async () => {
  assert.equal(requiresCatalogConfirmation(amora), true);
  assert.equal(requiresCatalogConfirmation(otherTones), false);
  assert.equal(await amoraShadeLink(amora, async slug => {
    assert.equal(slug, otherTones.slug);
    return otherTones;
  }), "/produto/" + otherTones.slug);
  for (const source of [otherTones, { ...amora, active: false }, { ...amora, mpn: null },
    ...catalogReviewSlugs.filter(slug => slug !== amora.slug).map(slug => ({ ...amora, slug }))]) {
    assert.equal(await amoraShadeLink(source, async () => assert.fail("unexpected lookup")), null);
  }
});

test("only a matching active CS6943 page can be linked", async () => {
  for (const candidate of [null, { ...otherTones, active: false }, { ...otherTones, mpn: "CS6942" },
    { ...otherTones, slug: otherTones.slug + "-01" }]) {
    assert.equal(await amoraShadeLink(amora, async () => candidate), null);
  }
});

const fixture = {
  active: true, inventory: { quantity: 999 }, priceCents: 500, baseBoxPieces: 36,
  baseBoxPriceCents: 18000, name: "Modelo", brand: { name: "Marca" },
  wholesalePackage: "Unidade de venda: unidade. Caixa com 36 unidades: R$ 180,00."
};

test("only the explicitly reviewed listings are held, regardless of inventory mode", () => {
  const slugs = [
    "base-liquida-soft-matte-fenzza-fz35038", "base-liquida-soft-matte-fenzza-fz35038-a",
    "base-liquida-full-cover-febella-bb50410", "base-liquida-full-cover-febella-bb50410-01",

    "base-facial-soft-matte-pink21-cs5673",
    "base-facial-super-matte-pink21-cs6430",
    "base-matte-amora-pink21-cs6942",
    "ativador-facial-de-limpeza-hidratante-dermachem-7908346902039",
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
    // No matching item in the current wholesale catalog. Leave other variants available.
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
    "perfume-lattafa-yara-rosa-30-ml",
    "agua-micelar-dermachem-acido-salicilico-7908346903548",
    "ardell-cola-para-cilios-individuais-lashtite-dark-adhesive-9cd94ee6",
    "sabonete-liquido-lovely-pitaya-rosa-mosqueta-face-beautiful-fb478-u",
    "amor-anjo-estojo-de-maquiagem-7-em-1-am-kt004-rosa",
    "disquinhos-fofinhos-de-algodao-dalla-makeup-g315551374",
    "dermachem-sabonete-facial-de-rosa-mosqueta-para-pele-sensivel-e-extrasseca-666e9981",
    "body-splash-desodorante-colonia-you-mist-you-luluca-by-melu-rr-r5300",
    "corretivo-liquido-blow-so-real-ruby-rose-hb-m604",
    "corretivo-liquido-blow-so-real-ruby-rose-hb-m604g",
    "meu-diario-de-maquiagem-gato-safibook-7898451960324",
    "serum-facial-safira-7898451967699",
    "amor-anjo-estojo-de-maquiagem-7-em-1-am-kt004-azul",
    "gel-esfoliante-facial-acido-salicilico-dermachem-100g",
    "sabonete-liquido-facial-acido-salicilico-dermachem"
  ];
  assert.deepEqual(catalogReviewSlugs, slugs);
  assert.equal(slugs.filter(historicalPhotoNotice).length, 60);
  assert.equal(historicalPhotoNotice("paleta-de-sombras-de-quatro-tons-amor-anjo-6-g-am-ms055"), "Confirme a disponibilidade e a embalagem pelo WhatsApp.");
  assert.equal(requiresCatalogConfirmation({ slug: "jummyju-lenco-facial-removedor-de-maquiagem-30-unidades" }), false);
  assert.equal(historicalPhotoNotice("discoteen-batom-no-stress-hb86231"), null);
  assert.equal(historicalPhotoNotice("lip-gloss-com-chaveiro-sarah-s-beauty-s6733"), null);
  assert.equal(requiresCatalogConfirmation({ slug: "lapis-de-olho-marrom-febella-lo3023" }), false);
  assert.equal(requiresCatalogConfirmation({ slug: "lapis-de-olho-marrom-febella-l3023z50" }), false);
  assert.equal(historicalPhotoNotice("pinca-para-cilios-com-acabamento-colorido-la-bella"), null);
  for (const slug of slugs) {
    const product = { ...fixture, slug };
    for (const mode of [true, false]) {
      assert.equal(isProductStockConsultationRequired(product, mode), true);
      assert.equal(productWholesaleOrderQuantityLimit(product, mode), 0);
    }
    assert.equal(productShortStockLabel(product), "Sob consulta");
    assert.equal(productStockTone(product), "consultation");
    assert.equal(productCardPricing(product).unitPriceCents, null);
    assert.equal(productCardPricing(product).package, null);
    const seoProduct = product as unknown as Parameters<typeof productJsonLd>[0];
    assert.equal(productJsonLd(seoProduct), null);
    assert.doesNotMatch(productMetaDescription(seoProduct), /R\$|disponível|indisponível/);
    const message = new URL(buildProductWhatsAppHref(product)).searchParams.get("text")!;
    assert.ok(message.includes(slug) && message.includes("estoque"));
    assert.ok(!message.includes("R$") && !message.includes("36 unidades"));
    assert.equal(requiresCatalogConfirmation({ slug: slug + "-outro" }), false);
  }
});

test("only the verified salicylic barcode resolves to the individual 250 ml offer", () => {
  assert.equal(replacementForBarcode("7908346903548"), "agua-micelar-acido-salicilico-dermachem-250ml");
  for (const code of ["", "790834690354", "7908346903548-01", "7908346902039", "234716"]) {
    assert.equal(replacementForBarcode(code), undefined);
  }
});

test("Ardell and green cleanser remain orderable, while both unverified blue offers require WhatsApp", () => {
  for (const [slug, unit] of [
    ["ardell-cola-escura-para-cilios-individuais-lashtite-234716", 850],
    ["agua-micelar-acido-salicilico-dermachem-250ml", 700]
  ] as const) {
    const product = {
      ...fixture, slug, priceCents: unit, baseBoxPieces: 12, baseBoxPriceCents: 12 * unit,
      descriptionPt: "Atacado", wholesalePackage: null, stockStatus: "Em estoque",
      category: { label: "Teste" }, image: "/product.jpg", gallery: [], skus: []
    };
    assert.equal(requiresCatalogConfirmation(product), false);
    assert.equal(productCardPricing(product).unitPriceCents, unit);
    assert.equal(productJsonLd(product as unknown as Parameters<typeof productJsonLd>[0])?.offers.price, (12 * unit / 100).toFixed(2));
  }
  for (const slug of ["ativador-facial-de-limpeza-hidratante-dermachem-120ml", "dermachem-ativador-facial-de-limpeza-hidratante-com-efeito-matte-4673e11f"]) {
    assert.equal(requiresCatalogConfirmation({ slug }), true);
  }
  assert.equal(requiresCatalogConfirmation({ slug: "dermachem-agua-micelar-10-em-1-b6d7342b" }), false);
});

test("confirmed packs keep their original full package totals without obsolete consultation copy", () => {
  const cases = [
    ["alinhador-anti-frizz-wax-stick-pink21-cs7129", 12, 11160, "Alinhador anti-frizz Wax Stick PINK21 CS7129."],
    ["aozy-gloss-labial-sweet-life-al211", 24, 15600, "Gloss labial Sweet Life AOZY, modelo AL211."],
    ["base-hidratante-pink-tint-pink21-cs6374", 24, 14160, "Base hidratante Pink Tint PINK21 CS6374."],
    ["base-liquida-soft-blend-miss-corina-d-004", 36, 27000, "Base líquida Soft Blend Miss Corina D-004."],
    ["agua-termal-fresh-mist-hudamoji-hdbc011", 24, 32380, "Água termal Fresh Mist Hudamoji HDBC011."],
    ["hon-gloss-labial-banana-split-com-chaveiro-lp-014", 24, 14400, "Gloss labial Banana Split com chaveiro HON, modelo LP-014."],
    ["kaliya-beauty-gloss-labial-ice-cream-77066", 24, 13200, "Gloss labial Ice Cream Kaliya Beauty, modelo 77066."],
    ["sarah-s-beauty-kit-gloss-e-batom-matte-s8386", 24, 13920, "Kit gloss e batom matte Sarah's Beauty, modelo S8386."],
    ["sombra-flor-protetor-labial-de-manteiga-de-cacau", 100, 15000, "Protetor labial de manteiga de cacau Sombra Flor."],
    ["vivai-balm-labial-bloomy-3426-1-1", 36, 12240, "Balm labial Bloomy ViVai, modelo 3426.1.1."],
    ["yoyo-maquiamor-base-liquida-yyc-0169-a", 24, 21600, "Base líquida Yoyo Maquiamor, modelo YYC-0169-A."],
  ] as const;
  for (const [slug, pieces, priceCents, text] of cases) {
    const descriptionPt = text + " Disponibilidade sob consulta.";
    const product = {
      ...fixture, slug, descriptionPt, baseBoxPieces: pieces, baseBoxPriceCents: priceCents,
      priceCents: Math.round(priceCents / pieces), wholesalePackage: null, stockStatus: "Em estoque",
      category: { label: "Teste" }, image: "/product.jpg", gallery: [], skus: []
    };
    assert.equal(requiresCatalogConfirmation(product), false);
    assert.equal(isProductStockConsultationRequired(product, false), false);
    assert.ok(productWholesaleOrderQuantityLimit(product, false) >= pieces);
    assert.deepEqual(productCardPricing(product).package, { pieces, priceCents });
    assert.equal(reviewedProductDetail(slug, [], descriptionPt).description, text);
    const updated = descriptionPt + " Lote novo.";
    assert.equal(reviewedProductDetail(slug, [], updated).description, updated);
    assert.equal(reviewedProductDetail(slug + "-outro", [], descriptionPt).description, descriptionPt);
    const data = productJsonLd(product as unknown as Parameters<typeof productJsonLd>[0]);
    assert.equal(data?.description, text);
    assert.equal(data?.offers.price, (priceCents / 100).toFixed(2));
  }
});

test("each disputed photo is suppressed only for the mismatched model", () => {
  for (const [i, filename] of [[0, "package-fz35038.jpg"], [2, "package-bb50410.jpg"]] as const) {
    const slug = catalogReviewSlugs[i];
    const gallery = ["front.jpg", "/products/" + slug + "/" + filename + "?v=10", "other.jpg"];
    assert.deepEqual(reviewedProductDetail(slug, gallery, "").gallery, ["front.jpg", "other.jpg"]);
    assert.deepEqual(reviewedProductDetail(catalogReviewSlugs[i + 1], gallery, "").gallery, gallery);
    assert.equal(reviewedProductDetail(slug, gallery, "Texto novo").description, "Texto novo");
  }
});

test("YYA display clarification preserves billing and does not override new source text", () => {
  const product = { ...fixture, slug: yya };
  assert.equal(requiresCatalogConfirmation(product), false);
  assert.match(reviewedWholesaleText(product)!, /Venda somente por embalagem fechada/);
  assert.deepEqual(productCardPricing(product).package, { pieces: 36, priceCents: 18000 });
  assert.equal(reviewedWholesaleText({ ...product, wholesalePackage: "Novo lote" }), "Novo lote");
  assert.equal(reviewedWholesaleText({ ...product, slug: "outro" }), fixture.wholesalePackage);
  assert.equal(productCardPricing({ ...product, promotionEnabled: true, promotionPackagePriceCents: 15000 }).package?.priceCents, 15000);
});

test("old carts retain the inquiry model outside the priced subtotal", () => {
  const line = { name: "Base BB50410", slug: catalogReviewSlugs[2], catalogConfirmationRequired: true };
  const text = new URL(buildCartWhatsAppHref([], 0, null, [line])).searchParams.get("text")!;
  assert.ok(text.includes(line.name) && text.includes(line.slug) && !text.includes("R$"));
  const cart = [{ quantity: 36, packagePieces: 36, product: { ...fixture, name: "YYA-A25" } }];
  const mixed = new URL(buildCartWhatsAppHref(cart, 18000, null, [line])).searchParams.get("text")!;
  assert.match(mixed, /YYA-A25.*180,00[^]*Fora do subtotal:[^]*Base BB50410/);
});

test("package labels require an approved slug and matching current sales terms", () => {
  const original = "Unidade de venda: unidade. Caixa com 24 unidades: R$ 160,80.";
  const product = { slug: "base-matte-colors-pink21-cs6434", wholesalePackage: original };
  assert.equal(reviewedWholesaleText(product, 24, 16080), "Venda somente por embalagem fechada. Caixa com 24 unidades: R$ 160,80.");
  assert.equal(reviewedWholesaleText(product, 12, 16080), original);
  assert.equal(reviewedWholesaleText(product, 24, 12000), original);
  assert.equal(reviewedWholesaleText(product, null, null), original);
  assert.equal(reviewedWholesaleText({ ...product, slug: "outro" }, 24, 16080), original);
  assert.equal(reviewedWholesaleText({ ...product, wholesalePackage: "Novo lote" }, 24, 16080), "Novo lote");
  const other = {
    slug: "balsamo-labial-kiss-me-com-pingente-de-coracao-cocofleur-cf1061",
    wholesalePackage: "Unidade de venda: unidade. Caixa: 24 unidades; preço da embalagem R$ 129,60."
  };
  assert.equal(reviewedWholesaleText(other, 24, 12960), "Venda somente por embalagem fechada. Caixa: 24 unidades; preço da embalagem R$ 129,60.");
});

test("only the mismatched Dermachem tube image is excluded from the micellar water gallery", () => {
  const slug = "agua-micelar-dermachem-acido-salicilico-7908346903548";
  const bad = "/products/" + slug + "/package-clean-7908346903548.jpg";
  const gallery = ["front.jpg", bad, bad + "?v=2", "new.jpg"];
  assert.deepEqual(reviewedProductDetail(slug, gallery, "Atual"), { gallery: ["front.jpg", "new.jpg"], description: "Atual" });
  assert.deepEqual(reviewedProductDetail("outro", gallery, "Atual").gallery, gallery);
});

test("hide the old supplier case price only on the held Cookie reference", () => {
  const slug = "wike-make-skin-douce-cream-espuma-de-limpeza-cookie-wm0054-b-3c9bf51e";
  const original = "Espuma de limpeza para rosto e corpo; embalagem com válvula pump. Caixa master com 48 peças; valor R$ 282,72 preservado literalmente, sem correção aritmética.";
  assert.equal(reviewedProductDetail(slug, [], original).description, "Espuma de limpeza para rosto e corpo; embalagem com válvula pump.");
  assert.equal(reviewedProductDetail(slug + "-other", [], original).description, original);
  assert.equal(reviewedProductDetail(slug, [], "Updated").description, "Updated");
});

test("only the unrelated fragrance sheet is excluded from the cherry offer", () => {
  const slug = "body-splash-melancia-morango-maracuja-7908346904040";
  const gallery = ["/cherry.jpg", "/products/" + slug + "/package-clean-7908346904040.jpg"];
  assert.deepEqual(reviewedProductDetail(slug, gallery, "Cereja").gallery, [gallery[0]]);
  assert.deepEqual(reviewedProductDetail("other", gallery, "Cereja").gallery, gallery);
  const product = { ...fixture, slug, gallery, mpn: null, skus: [], category: { label: "Corpo" }, stockStatus: "Em estoque", image: gallery[0], name: "Cereja", descriptionPt: "Cereja" };
  const data = productJsonLd(product as unknown as Parameters<typeof productJsonLd>[0]);
  assert.ok(data?.image?.some(src => src.endsWith("/cherry.jpg")));
  assert.ok(!data?.image?.some(src => src.includes("package-clean-7908346904040.jpg")));
});

test("scoped pack and missing-source holds keep confirmed matches out of the consultation list", () => {
  assert.equal(pending.unconfirmedPacks.length, 2);
  assert.equal(pending.missingReferences.length, 396);
  assert.equal(new Set(catalogReviewSlugs).size, catalogReviewSlugs.length);
  const original = "Esfoliante corporal em pote. Caixa master: 36 pecas; valor da caixa master: R$ 215,64.";
  const held = "wike-make-skin-douce-cream-esfoliante-corporal-cheesecake-de-framboesa-wm0055-a-ca1bcbd3";
  assert.equal(reviewedProductDetail(held, [], original).description, "Esfoliante corporal em pote.");
  assert.equal(reviewedProductDetail("other", [], original).description, original);
  for (const slug of [
    "lip-gloss-lapis-boca-3-em-1-bobbi-rara-brb-048192",
    "body-splash-melancia-morango-maracuja-7908346904040",
    "cleansing-oil-make-melt-by-natalia-beauty-ruby-rose-hb-s3000",
    "macrilan-dupla-de-esponjas-para-maquiagem-ep21",
    "macrilan-esponja-gota-chanfrada-para-maquiagem-ep10",
    "macrilan-esponja-gota-chanfrada-para-maquiagem-ep23",
    "macrilan-esponja-gota-para-maquiagem-ep08",
    "macrilan-esponja-gota-para-maquiagem-ep09",
    "macrilan-esponja-individual-redonda-para-maquiagem-ej1-14",
    "macrilan-kit-com-5-mini-esponjas-de-maquiagem-ep22",
    "sabonete-espuma-facial-e-corporal-cotton-candy-poran-pr421",
    "sabonete-espuma-facial-e-corporal-strawberry-love-poran-pr451",
    "serum-peonia-7908346903685",
    "serum-peonia-dermachem-7908346903685",
    "base-liquida-matte-love-rain-cover-up-lr-f2016-cor-01",
    "base-liquida-matte-love-rain-cover-up-lr-f2016-cor-02",
    "base-liquida-matte-love-rain-cover-up-lr-f2016-cor-06",
    "marca-nao-informada-escova-de-massagem-facial-e-corporal-curva-lb03-16",
  ]) assert.equal(requiresCatalogConfirmation({ slug }), false);
});

test("identityReview protects only the newly reviewed references, keeping the confirmed packs and promotions available", () => {
  assert.equal(pending.identityReview.length, 4);
  for (const slug of pending.identityReview) {
    assert.equal(requiresCatalogConfirmation({ slug }), true);
    assert.equal(reviewedWholesaleText({ slug, wholesalePackage: "Caixa com preço antigo" }), "Confirme o preço e a quantidade por embalagem pelo WhatsApp.");
  }
  for (const slug of [
    "clean-girl-esponja-esfoliante-facial-e-corporal-ruby-rose-hb-a7000",
    "honey-scrub-esfoliante-labial-vivai-342211",
    "sombra-para-sobrancelhas-perfect-colors-vivai-201941",
    "base-liquida-matte-love-rain-cover-up-lr-f2016-cor-01",
    "base-liquida-matte-love-rain-cover-up-lr-f2016-cor-02",
    "base-liquida-matte-love-rain-cover-up-lr-f2016-cor-06",
    "marca-nao-informada-escova-de-massagem-facial-e-corporal-curva-lb03-16",
  ]) assert.equal(requiresCatalogConfirmation({ slug }), false);
});

test("minimumReview protects only the newly reviewed references, keeping the confirmed packs and promotions available", () => {
  assert.equal(pending.minimumReview.length, 37);
  assert.equal(requiresCatalogConfirmation({ slug: "sabonete-liquido-lovely-pitaya-rosa-mosqueta-face-beautiful-fb478" }), false);
  for (const slug of pending.minimumReview) {
    assert.equal(requiresCatalogConfirmation({ slug }), true);
    assert.equal(reviewedWholesaleText({ slug, wholesalePackage: "Caixa com preço antigo" }), "Confirme o preço e a quantidade por embalagem pelo WhatsApp.");
  }
  for (const slug of [
    "cap-life-body-splash-3ed54a67",
    "dermachem-agua-micelar-10-em-1-b6d7342b",
    "dermachem-body-splash-glow-100-ml-6-fragrancias",
    "egipcia-makeup-20-henna-profissional-para-design-de-sobrancelhas-e0bc5184",
    "gel-argila-rosa-mosqueta-7908346900028",
    "gel-argila-rosa-mosqueta-7908346900660",
    "gel-argila-rosa-mosqueta-7908346900721-rev002",
    "makiaj-henna-para-design-de-sobrancelhas-c064f53c",
    "soul-bella-suplemento-alimentar-em-capsulas-0e9a7dc2",
    "soul-cosmeticos-agua-micelar-3cfb2437",
    "soul-cosmeticos-body-splash-linha-arabe-e796a2ef",
    "soul-cosmeticos-body-splash-masculino-linha-arabe-ead14e27",
    "soul-cosmeticos-body-splash-soul-red-secret-destinee-e-soul-c4ad7cc6",
    "soul-cosmeticos-desodorante-intimo-aerossol-baba-soul-ad4d4a3d",
    "soul-cosmeticos-gel-hidratante-baba-soul-sexy-beijavel-9b7f313b",
    "soul-cosmeticos-gelatina-capilar-baba-soul-a1b96cb6",
    "soul-cosmeticos-hidratante-corporal-glow-100-ml",
    "soul-cosmeticos-hidratante-labial-baba-soul-fdc68857",
    "soul-cosmeticos-mousse-micelar-facial-com-escova-2120a452",
    "soul-cosmeticos-sabonete-intimo-baba-soul-05b63595",
    "soul-cosmeticos-sabonete-liquido-facial-131c6559",
    "base-liquida-matte-love-rain-cover-up-lr-f2016-cor-01",
    "base-liquida-matte-love-rain-cover-up-lr-f2016-cor-02",
    "base-liquida-matte-love-rain-cover-up-lr-f2016-cor-06",
    "marca-nao-informada-escova-de-massagem-facial-e-corporal-curva-lb03-16",
  ]) assert.equal(requiresCatalogConfirmation({ slug }), false);
});

test("long inquiry summaries retain their product references without quoting a price", () => {
  for (const [slug, name, ref] of [
    ["creme-demaquilante-phalle-magic-phallebeauty-30-g-ph0864", "Creme demaquilante Phálle Magic Phállebeauty 30 g PH0864", "PH0864"],
    ["esfoliante-corporal-e-facial-coconut-misscare-by-miss-rose-230-g-mr083-c", "Esfoliante Corporal e Facial Coconut Misscare by Miss Rôse 230 g MR083/C", "MR083/C"],
  ]) {
    const product = { ...fixture, name, slug, stockStatus: "Sob consulta", promotionEnabled: false, promotionPackagePriceCents: null } as unknown as Parameters<typeof productJsonLd>[0];
    const summary = productMetaDescription(product);
    assert.ok(summary.includes(ref) && summary.includes("WhatsApp") && summary.length <= 130);
    assert.doesNotMatch(summary, /R\$/);
  }
});

test("S6733 is sold only as the confirmed 12-piece box, including in existing carts", () => {
  const box = {
    slug: "lip-gloss-com-chaveiro-sarah-s-beauty-s6733", stockStatus: "Em estoque",
    priceCents: 1050, baseBoxPieces: 12, baseBoxPriceCents: 12600,
    wholesalePackage: "Caixa com 12 unidades: R$ 126,00."
  };
  assert.equal(requiresCatalogConfirmation(box), false);
  assert.deepEqual(productCardPricing(box).package, { pieces: 12, priceCents: 12600 });
  assert.equal(productCardPricing(box).unitPriceCents, 1050);
  assert.equal(productWholesaleLineTotalCents(box, 1), 0);
  assert.equal(productWholesaleLineTotalCents(box, 12), 12600);
  assert.equal(productWholesaleLineTotalCents(box, 24), 25200);
  for (const stale of [
    { ...box, baseBoxPieces: 24 }, { ...box, baseBoxPriceCents: 25200 },
    { ...box, baseBoxPieces: null }, { ...box, priceCents: 525 },
    { ...box, wholesalePackage: "Caixa com 24 unidades: R$ 126,00." }
  ]) {
    assert.equal(requiresCatalogConfirmation(stale), true);
    assert.equal(productWholesaleOrderQuantityLimit(stale, false), 0);
    assert.equal(productCardPricing(stale).package, null);
    assert.equal(productWholesaleLineTotalCents(stale, 24), 0);
  }
});

test("the three superseded displays cannot be quoted from stale product rows", () => {
  for (const [slug, oldTotal, baseBoxPieces, baseBoxPriceCents] of [
    ["lip-balm-chaveiro-bobbi-rara-brb-127-138", 11520, 12, 12000],
    ["tinta-de-cabelo-neon-temporary-yoyomaquiamor-yyc-0065", 15600, 48, 24000],
    ["toque-special-esfoliante-corporal-e-facial-morango-ts5501003-bmq0002", 20400, 48, 40800]
  ] as const) {
    assert.equal(requiresCatalogConfirmation({ slug, baseBoxPieces: 24, baseBoxPriceCents: oldTotal }), true);
    assert.equal(requiresCatalogConfirmation({ slug, baseBoxPieces, baseBoxPriceCents }), false);
    assert.equal(requiresCatalogConfirmation({ slug: slug + "-outro", baseBoxPieces: 24, baseBoxPriceCents: oldTotal }), false);
  }
});

test("quoted pack disputes stay inquiry-only without affecting siblings or owner promotions", () => {
  assert.equal(new Set(pending.quoteReview).size, 42);
  for (const slug of ["paleta-de-sombras-2-em-1-sombra-e-iluminador-amor-anjo-am-ms018",
    "mascara-facial-de-tecido-ruby-skin-ruby-rose-hb-704"]) {
    assert.ok(pending.quoteReview.includes(slug));
  }
  for (const slug of ["base-liquida-matte-love-rain-cover-up-lr-f2016-cor-01", "base-liquida-matte-love-rain-cover-up-lr-f2016-cor-02", "base-liquida-matte-love-rain-cover-up-lr-f2016-cor-06", "marca-nao-informada-escova-de-massagem-facial-e-corporal-curva-lb03-16", "alleva-serum-facial-anti-acne-13-em-1-al7004"]) {
    assert.equal(requiresCatalogConfirmation({ slug }), false);
  }
});

test("traced packaging and price conflicts stay isolated from matching sibling references", () => {
  assert.equal(new Set(pending.traceReview).size, 14);
  for (const slug of pending.traceReview) {
    assert.ok(requiresCatalogConfirmation({ slug }));
    assert.ok(!pending.quoteReview.includes(slug));
  }
  for (const slug of [
    "iluminador-e-blush-2-em-1-bobbi-rara-bb5199",
    "batom-all-day-matte-vivai-3244-1-1",
    "batom-duo-glam-vivai-3238-1-1",
    "mascara-de-cilios-eyelashes-vivai-2228-1-1",
    "mascara-de-cilios-mask-bordo-vivai-2231-1-1",
    "mascara-de-cilios-viv-2223-1-1"
  ]) assert.equal(requiresCatalogConfirmation({ slug }), false);
});

test("Balm Creamy Mel needs a confirmed sales pack without holding Gloss Bani", () => {
  for (const slug of ["balm-creamy-mel-vivai-3359-1-1", "balm-creamy-mel-vivai-335911"]) {
    assert.equal(requiresCatalogConfirmation({ slug }), true);
    assert.doesNotMatch(reviewedWholesaleText({ slug, wholesalePackage: "Caixa com 12 unidades: R$ 58,80." }) ?? "", /58,80|12 unidades/);
  }
  for (const slug of ["gloss-magico-bani-vivai-3320-1-1", "gloss-magico-bani-vivai-332011"]) {
    assert.equal(requiresCatalogConfirmation({ slug }), false);
  }
});

test("inquiry-only supplier references do not replace later merchant copy", () => {
  assert.equal(requiresCatalogConfirmation({ slug: "kit-de-duas-esponjas-para-maquiagem-la-bella" }), true);
  assert.equal(reviewedProductDetail("kit-de-duas-esponjas-para-maquiagem-la-bella", [], "Nova embalagem").description, "Nova embalagem");
  assert.equal(requiresCatalogConfirmation({ slug: "amor-anjo-po-de-banana-8aeeca01" }), true);
  assert.equal(reviewedProductDetail("amor-anjo-po-de-banana-8aeeca01", [], "Nova embalagem").description, "Nova embalagem");
});

test("confirmed catalog prices retain the printed total even when unit prices are rounded", () => {
  for (const [slug, priceCents, baseBoxPieces, baseBoxPriceCents] of [
    ["alleva-serum-facial-blend-de-vitaminas-10-em-1-al7006", 680, 24, 16300],
    ["lapis-delineador-de-olhos-a-prova-d-agua-fenzza-fz14041", 660, 24, 15840],
    ["amor-anjo-estojo-de-maquiagem-floral-am-kt003-rosa-variacoes-01-a-04", 3100, 6, 18600],
    ["base-em-bastao-matte-base-stick-belle-angel-rb018", 828, 24, 19870],
    ["yoyo-maquiamor-paleta-de-sombras-yy-bx012-b", 900, 24, 21600]
  ] as const) {
    const product = { ...fixture, slug, stockStatus: "Sob consulta", wholesalePackage: null, priceCents, baseBoxPieces, baseBoxPriceCents };
    assert.equal(requiresCatalogConfirmation(product), false);
    assert.equal(productCardPricing(product).displayPriceCents, priceCents);
    assert.equal(productWholesaleLineTotalCents(product, baseBoxPieces), baseBoxPriceCents);
    assert.equal(productWholesaleLineTotalCents(product, 1), 0);
  }
});

test("the unit quote for YOYO-FIX does not create a ten-box offer with an unverified quantity", () => {
  const product = { ...fixture, slug: "yoyo-maquiamor-fixador-de-maquiagem-yoyo-fix", priceCents: 850 };
  assert.equal(verifiedInquiryPrice(product), 850);
  assert.equal(verifiedInquiryPrice({ ...product, priceCents: 851 }), null);
  assert.equal(verifiedInquiryPrice({ ...product, slug: "other" }), null);
  assert.equal(productCardPricing(product).package, null);
  assert.equal(productWholesaleOrderQuantityLimit(product), 0);
  assert.equal(productWholesaleLineTotalCents(product, 120), 0);
});
