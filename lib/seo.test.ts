import test from "node:test";
import assert from "node:assert/strict";
import reviewedProductVolumes from "./reviewed-product-volumes.json";
import {
  brandDisplayDescription,
  brandIntroText,
  brandMetaDescription,
  brandMetadataTitle,
  catalogIndexing,
  categoryIntroText,
  categoryMetaDescription,
  categoryMetadataTitle,
  guideArticleJsonLd,
  itemListJsonLd,
  META_DESCRIPTION_MAX_LENGTH,
  productJsonLd,
  productMetaDescription,
  storefrontMetadata,
  storeJsonLd
} from "@/lib/seo";

const mojibakePattern = /[莽茫谩贸煤铆玫锚]/;

const sampleProduct = {
  active: true,
  name: "Batom Duo Lip Twice Ruby Rose HB-L6203",
  slug: "batom-duo-lip-twice-ruby-rose-hb-l6203",
  priceCents: 975,
  baseBoxPieces: 1,
  baseBoxPriceCents: 975,
  descriptionPt: "Batom líquido para reposição em loja e compra no atacado.",
  image: "/uploads/products/batom.jpg",
  gallery: [],
  volume: "",
  gtin: null,
  mpn: "HB-L6203",
  finish: "",
  weightGrams: null,
  brand: { name: "Ruby Rose" },
  category: { label: "Lábios" },
  inventory: { quantity: 12 },
  skus: []
} as unknown as Parameters<typeof productMetaDescription>[0];

test("long wholesale names keep the item identity alongside the full terms", () => {
  const product = { ...sampleProduct, name: "Batom hidratante de longa duração para revenda em lojas de cosméticos Ruby Rose HB-L6203" };
  const meta = productMetaDescription(product);
  assert.match(meta, /HB-L6203/);
  assert.match(meta, /9,75 por embalagem/);
  assert.match(meta, /Pedido mínimo R\$ 500,00\.$/);
  assert.ok(meta.length <= META_DESCRIPTION_MAX_LENGTH);
});

test("a single verified SKU may fill sku but never mpn or a different variant", () => {
  const row = { ...sampleProduct, mpn: null };
  const single = { code: "HB-L6203", active: true } as typeof row.skus[number];
  const result = productJsonLd({ ...row, skus: [single] });
  assert.equal(result?.sku, single.code);
  assert.equal(result?.mpn, undefined);
  for (const skus of [[single, single], [{ ...single, active: false }], [{ ...single, code: "6203" }], [{ ...single, code: "HB-L620" }]]) {
    assert.equal(productJsonLd({ ...row, skus })?.sku, undefined);
  }
});

test("long items without a reference retain a complete identity and the minimum", () => {
  const product = { ...sampleProduct, mpn: null, brand: { ...sampleProduct.brand, name: "MaisYou Beauty" },
    name: "MaisYou Beauty Gel aromatizante Blow Candy Cream com aroma de chiclete para virilha e corpo",
    baseBoxPriceCents: 13200 };
  const description = productMetaDescription(product);
  assert.match(description, /Blow Candy Cream com aroma de chiclete para virilha e corpo/);
  assert.match(description, /132,00/);
  assert.match(description, /Pedido mínimo R\$ 500,00\.$/);
  assert.ok(description.length <= META_DESCRIPTION_MAX_LENGTH);
});

test("builds useful brand landing copy from real catalog facts", () => {
  assert.equal(brandMetadataTitle("Ruby Rose"), "Ruby Rose no atacado para revenda");
  assert.equal(brandMetadataTitle("Ruby Rose", 2), "Ruby Rose no atacado - página 2");

  const description = brandMetaDescription("Ruby Rose", 72);
  const intro = brandIntroText("Ruby Rose", 72);
  assert.match(description, /72 produtos/i);
  assert.match(description, /pedido mínimo de R\$ 500,00/i);
  assert.match(intro, /lojistas e revendedores/i);
  assert.match(intro, /entrega por CEP/i);
  assert.match(brandMetaDescription("Ruby Rose", 72, 2), /^Página 2:/i);
  assert.ok(description.length <= META_DESCRIPTION_MAX_LENGTH);
  assert.doesNotMatch(`${description} ${intro}`, /a ajustar|produto\(s\)|Descrição da marca/i);
  assert.equal(brandDisplayDescription("Descrição da marca a ajustar."), "");
  assert.equal(brandDisplayDescription("Ruby Rose no atacado RosaGiro."), "");
  assert.equal(brandDisplayDescription("Maquiagem brasileira com linhas para rosto e lábios."), "Maquiagem brasileira com linhas para rosto e lábios.");
});

test("builds local Portuguese category metadata without mechanical wording", () => {
  assert.equal(categoryMetadataTitle("Todas as categorias", true), "Cosméticos no atacado para revenda");
  assert.equal(categoryMetadataTitle("Rosto", false), "Rosto no atacado para revenda");
  assert.equal(categoryMetadataTitle("Rosto", false, 2), "Rosto no atacado para revenda - página 2");

  const description = categoryMetaDescription("Rosto", 326, false);
  assert.match(description, /Rosto no atacado/i);
  assert.match(description, /326 produtos/i);
  assert.match(description, /pedido mínimo R\$ 500,00/i);
  assert.doesNotMatch(description, /produto\(s\)|catálogo RosaGiro:/i);
  assert.doesNotMatch(description, mojibakePattern);
  assert.match(categoryMetaDescription("Rosto", 326, false, 2), /^Página 2:/i);
  assert.ok(description.length <= META_DESCRIPTION_MAX_LENGTH);
});

test("builds category intro copy for the rendered shelf", () => {
  const intro = categoryIntroText("Lábios", 42, false);
  assert.match(intro, /Lábios no atacado/i);
  assert.match(intro, /42 produtos/i);
  assert.match(intro, /lojistas|revenda/i);
  assert.doesNotMatch(intro, mojibakePattern);
});

test("builds natural product metadata for wholesale product pages", () => {
  const description = productMetaDescription(sampleProduct);
  assert.match(description, /Ruby Rose/i);
  assert.match(description, /R\$\s*9,75 por embalagem/i);
  assert.match(description, /disponível para pedido/i);
  assert.match(description, /pedido mínimo R\$ 500,00/i);
  assert.doesNotMatch(description, mojibakePattern);
  assert.ok(description.length <= META_DESCRIPTION_MAX_LENGTH);
});

test("publishes verified dimensions for the default social image", () => {
  const metadata = storefrontMetadata({
    title: "Cosméticos no atacado",
    description: "Cosméticos no atacado para lojistas e revendedores.",
    path: "/"
  });
  const image = Array.isArray(metadata.openGraph?.images) ? metadata.openGraph.images[0] : null;

  assert.deepEqual(image, {
    url: "http://localhost:3000/brand/rosagiro-og.png",
    width: 1200,
    height: 630,
    alt: "RosaGiro - cosméticos no atacado"
  });
});

test("builds truthful merchant product data without invented reviews", () => {
  const product = {
    ...sampleProduct,
    inventory: { quantity: 0 },
    skus: [
      {
        id: "sku-rose",
        name: "Rose",
        code: "HB-L6203-ROSE",
        image: "/uploads/products/batom-rose.jpg",
        priceCents: 1090,
        quantity: 8,
        active: true,
        sortOrder: 0
      }
    ]
  } as unknown as Parameters<typeof productJsonLd>[0];
  const data = productJsonLd(product);

  assert.ok(data);
  assert.equal(data.url, "http://localhost:3000/produto/batom-duo-lip-twice-ruby-rose-hb-l6203");
  assert.equal(data.offers.availability, "https://schema.org/InStock");
  assert.equal(data.offers.price, "9.75");
  assert.equal(
    data.offers.hasMerchantReturnPolicy["@id"],
    "http://localhost:3000/trocas-e-devolucoes#policy"
  );
  assert.ok(data.image?.includes("http://localhost:3000/uploads/products/batom-rose.jpg"));
  assert.equal("aggregateRating" in data, false);
  assert.equal("review" in data, false);
  assert.equal(data.sku, "HB-L6203");
  assert.equal(data.gtin, undefined);

  const availablePackageData = productJsonLd({
    ...product,
    inventory: { quantity: 12 },
    skus: product.skus.map((sku) => ({ ...sku, quantity: 0 }))
  });
  assert.ok(availablePackageData);
  assert.equal(availablePackageData.offers.availability, "https://schema.org/InStock");
});

test("omits the product image when the catalog has no item photography", () => {
  const data = productJsonLd({ ...sampleProduct, image: "", gallery: [] });
  assert.ok(data);
  assert.equal(Object.hasOwn(data, "image"), false);
  assert.equal(data.offers.price, "9.75");
});

test("omits Product structured data for source products that require consultation", () => {
  const product = {
    ...sampleProduct,
    stockStatus: "Sob consulta",
    wholesalePackage: "Unidade de venda: pacote. Caixa sob consulta.",
    baseBoxPieces: null,
    baseBoxPriceCents: null,
    inventory: { quantity: 999 }
  } as unknown as Parameters<typeof productJsonLd>[0];
  const data = productJsonLd(product);
  const description = productMetaDescription(product);

  assert.equal(data, null);
  assert.match(description, /preço por pacote/i);
  assert.match(description, /embalagem e preço via WhatsApp/i);
  assert.doesNotMatch(description, /\.\.\.$/);
});

test("uses exact package totals and permits purchase without managed stock", () => {
  const product = {
    ...sampleProduct,
    name: "Batom Ruby Rose",
    priceCents: 347,
    baseBoxPieces: 3,
    baseBoxPriceCents: 1000,
    inventory: { quantity: 2 }
  };
  const data = productJsonLd(product);
  assert.ok(data);
  assert.equal(data.offers.price, "10.00");
  assert.equal(data.offers.availability, "https://schema.org/InStock");
  assert.ok(data.additionalProperty.some((entry) => entry.name === "Unidades por embalagem" && entry.value === "3"));
  assert.match(productMetaDescription(product), /R\$\s*10,00 por embalagem.*disponível para pedido/i);
  const available = { ...product, inventory: { quantity: 3 } };
  assert.equal(productJsonLd(available)?.offers.availability, "https://schema.org/InStock");
  assert.match(productMetaDescription(available), /R\$\s*10,00 por embalagem \(aprox\. R\$\s*3,33\/un\.\), disponível para pedido/i);
});

test("omits Product structured data when the package cannot support an offer", () => {
  const product = { ...sampleProduct, baseBoxPieces: null, baseBoxPriceCents: null };
  const data = productJsonLd(product);
  assert.equal(data, null);
});

test("omits a placeholder brand from eligible Product structured data", () => {
  const product = {
    ...sampleProduct,
    name: "Marca não informada Paleta MYJ-0920",
    brand: { ...sampleProduct.brand, name: "Marca não informada" }
  };
  const data = productJsonLd(product);

  assert.ok(data);
  assert.equal(data.name, "Paleta MYJ-0920");
  assert.equal(data.brand, undefined);
  assert.doesNotMatch(productMetaDescription(product), /marca não informada/i);
});

test("uses the resolved canonical consistently in product and offer URLs", () => {
  const data = productJsonLd(sampleProduct, "canonical-product");
  assert.ok(data);
  assert.equal(data.url, "http://localhost:3000/produto/canonical-product");
  assert.equal(data["@id"], `${data.url}#product`);
  assert.equal(data.offers.url, data.url);
});

test("links the published Brazil return policy without duplicating editable rules", () => {
  const data = storeJsonLd({
    storeName: "RosaGiro",
    email: "rosagiroatacado@gmail.com",
    whatsapp: "+55 11 97079-2390",
    street: "Rua Exemplo",
    number: "100",
    complement: null,
    district: "Centro",
    city: "São Paulo",
    state: "SP",
    cep: "01000-000",
    instagramUrl: "",
    facebookUrl: "",
    tiktokUrl: ""
  } as unknown as Parameters<typeof storeJsonLd>[0]);

  assert.equal(data.hasMerchantReturnPolicy.applicableCountry, "BR");
  assert.equal(data.hasMerchantReturnPolicy.merchantReturnLink, "http://localhost:3000/trocas-e-devolucoes");
  assert.equal("merchantReturnDays" in data.hasMerchantReturnPolicy, false);
  assert.equal(data.address.streetAddress, "Rua Paula Sousa, 529, Box A01");
  assert.equal(data.parentOrganization.address.streetAddress, "Rua Conselheiro Dantas, 408, Loja 2088");
  assert.equal(data.parentOrganization.location.length, 1);
  assert.match(data.parentOrganization.location[0].name, /LA BELLA/);
  assert.equal(data.address.postalCode, "01027-001");
  assert.equal(data.parentOrganization.location[0].address.postalCode, "01027-001");
  assert.equal(data.parentOrganization.address.postalCode, "03032-020");
});

test("builds ItemList JSON-LD with absolute product URLs", () => {
  const data = itemListJsonLd([
    { name: "Produto A", path: "/produto/produto-a" },
    { name: "Produto B", path: "/produto/produto-b" }
  ]);

  assert.equal(data["@type"], "ItemList");
  assert.equal(data.itemListElement[0].position, 1);
  assert.equal(data.itemListElement[0].url, "http://localhost:3000/produto/produto-a");
  assert.equal(data.itemListElement[1].name, "Produto B");
});

test("builds Article JSON-LD for published guide pages", () => {
  const data = guideArticleJsonLd({
    slug: "como-comprar-cosmeticos-no-atacado",
    title: "Como comprar cosméticos no atacado",
    excerpt: "Guia para montar um pedido de revenda com mais segurança.",
    coverImage: "/uploads/guides/atacado.jpg",
    authorName: "Equipe RosaGiro",
    reviewerName: "Atendimento RosaGiro",
    reviewedAt: new Date("2026-07-03T12:00:00.000Z"),
    sourceNotes: "Conferencia do catalogo e do estoque RosaGiro.",
    publishedAt: new Date("2026-07-01T12:00:00.000Z"),
    updatedAt: new Date("2026-07-02T12:00:00.000Z")
  });

  assert.equal(data["@type"], "Article");
  assert.equal(data.headline, "Como comprar cosméticos no atacado");
  assert.equal(data.mainEntityOfPage, "http://localhost:3000/guias/como-comprar-cosmeticos-no-atacado");
  assert.equal(data.datePublished, "2026-07-01T12:00:00.000Z");
  assert.equal(data.author.name, "Equipe RosaGiro");
  assert.ok(data.reviewedBy);
  assert.equal(data.reviewedBy.name, "Atendimento RosaGiro");
  assert.equal(data.dateReviewed, "2026-07-03T12:00:00.000Z");
  assert.equal(data.citation, "Conferencia do catalogo e do estoque RosaGiro.");
  assert.equal(data.publisher["@id"], "http://localhost:3000/#store");
});

test("keeps paginated category pages self-canonical", () => {
  assert.deepEqual(
    catalogIndexing({
      path: "/categoria/all",
      page: 2,
      query: "",
      brand: "all",
      stockFilter: "all",
      sort: "featured",
      totalPages: 17
    }),
    {
      canonicalPath: "/categoria/all?page=2",
      shouldNoIndex: false
    }
  );
});

test("keeps filtered catalog URLs out of the index", () => {
  assert.deepEqual(
    catalogIndexing({
      path: "/categoria/all",
      page: 1,
      query: "",
      brand: "Ruby Rose",
      stockFilter: "ready",
      sort: "price-asc",
      totalPages: 17
    }),
    {
      canonicalPath: "/categoria/all",
      shouldNoIndex: true
    }
  );
});

test("marks out-of-range catalog pages as non-indexable", () => {
  assert.deepEqual(
    catalogIndexing({
      path: "/categoria/all",
      page: 99,
      query: "",
      brand: "all",
      stockFilter: "all",
      sort: "featured",
      totalPages: 17
    }),
    {
      canonicalPath: "/categoria/all",
      shouldNoIndex: true
    }
  );
});

test("uses the category canonical and noindex for price range pages", () => {
  assert.deepEqual(
    catalogIndexing({
      path: "/categoria/rosto",
      page: 2,
      query: "",
      brand: "all",
      stockFilter: "all",
      priceRange: "5-10",
      sort: "featured",
      totalPages: 17
    }),
    {
      canonicalPath: "/categoria/rosto",
      shouldNoIndex: true
    }
  );
});

test("uses the category canonical and noindex for subcategory filters", () => {
  assert.deepEqual(
    catalogIndexing({
      path: "/categoria/labios",
      page: 2,
      query: "",
      brand: "all",
      subcategory: "Batom",
      stockFilter: "all",
      sort: "featured",
      totalPages: 17
    }),
    { canonicalPath: "/categoria/labios", shouldNoIndex: true }
  );
});

test("keeps the purchase minimum and package prices complete across the eight sampled products", () => {
  const sampledProducts: Array<[string, string, number]> = [
    ["Apiderm Esfoliante corporal e facial de maracujá", "Apiderm", 9000],
    ["Apiderm Esfoliante corporal e facial de melancia", "Apiderm", 9000],
    ["Apiderm Esfoliante corporal e facial de morango", "Apiderm", 9000],
    ["Apinil Gelatina capilar antifrizz Babbaloko Uva", "Apinil", 7800],
    ["Bálsamo labial Lip Balm Glam Bobbi Rara BRB-465", "Bobbi Rara", 11520],
    ["Base Líquida Oh My Skin Miss Corina 25 ml D-009", "Miss Corina", 18000],
    ["Base Líquida Ruby Rose Blow Oh My Skin HB-M303", "Ruby Rose", 41400],
    ["Isis Óleo hidratante corporal Uva Merlot IS1109", "Isis", 9120]
  ];

  for (const [name, brand, packagePrice] of sampledProducts) {
    const product = {
      ...sampleProduct,
      name,
      brand: { ...sampleProduct.brand, name: brand },
      baseBoxPriceCents: packagePrice,
      descriptionPt: ""
    };
    const description = productMetaDescription(product);
    const packageAmount = (packagePrice / 100).toFixed(2).replace(".", ",");

    assert.ok(description.length <= META_DESCRIPTION_MAX_LENGTH, name);
    assert.ok(description.includes(name), name);
    assert.ok(description.includes(`R$ ${packageAmount} por embalagem`), name);
    assert.match(description, /\bdisponível para pedido\b/i, name);
    assert.match(description, /Pedido mínimo R\$ 500,00\.$/, name);
    assert.equal(productJsonLd(product)?.description, description, name);
  }
});

test("keeps minimum order, quantity and delivery complete for long category and brand metadata", () => {
  const category = categoryMetaDescription("Olhos e Sobrancelhas", 871);
  const brand = brandMetaDescription("Lovely by Face Beautifull", 46, 12);

  assert.match(category, /^Olhos e Sobrancelhas no atacado: 871 produtos por embalagem fechada\./);
  assert.match(category, /Pedido mínimo R\$ 500,00\. Entrega no Brasil\.$/);
  assert.match(brand, /^Página 12: Lovely by Face Beautifull no atacado\. 46 produtos por embalagem fechada\./);
  assert.match(brand, /Pedido mínimo de R\$ 500,00\. Entrega no Brasil\.$/);
  assert.ok(category.length <= META_DESCRIPTION_MAX_LENGTH);
  assert.ok(brand.length <= META_DESCRIPTION_MAX_LENGTH);
});

test("keeps the exact promotion price and purchase terms with an oversized product title", () => {
  const product = {
    ...sampleProduct,
    name: "Batom líquido de acabamento acetinado com aplicação precisa e apresentação especial para exposição no balcão da loja",
    baseBoxPieces: 120,
    baseBoxPriceCents: 180000,
    promotionEnabled: true,
    promotionPackagePriceCents: 123450
  };

  const description = productMetaDescription(product);
  const data = productJsonLd(product);

  assert.equal(description, "R$ 1.234,50 por embalagem. Disponível para pedido. Pedido mínimo R$ 500,00.");
  assert.equal(data?.offers.price, "1234.50");
  assert.ok(data?.additionalProperty.some((entry) => entry.name === "Unidades por embalagem" && entry.value === "120"));
});

test("retains the consultation instruction when the product title exceeds the metadata budget", () => {
  const product = {
    ...sampleProduct,
    slug: "base-liquida-soft-matte-fenzza-fz35038",
    name: "Base líquida de acabamento matte com apresentação especial para revenda e reposição de vitrine",
    baseBoxPriceCents: 975
  };

  const description = productMetaDescription(product);
  assert.ok(description.length <= META_DESCRIPTION_MAX_LENGTH);
  assert.match(description, /Confirme estoque, preço e quantidade por embalagem pelo WhatsApp\.$/);
  assert.doesNotMatch(description, /R\$/);
  assert.equal(productJsonLd(product), null);
});

test("keeps pack quantity, full amounts, and color conditions in the source Product description", () => {
  const descriptionPt = [
    "Base líquida Love Rain da linha Cover Up, com acabamento matte.",
    "Referência LR-F2016-1, cor 01.",
    "Esta oferta contém 10 unidades da mesma cor, por R$ 70,00, equivalente a R$ 7,00 por unidade.",
    "Compra em múltiplos de 10 unidades.",
    "A cartela de cores é uma referência: neste link, o envio corresponde somente à cor 01 exibida no anúncio."
  ].join(" ");
  const data = productJsonLd({ ...sampleProduct, descriptionPt, mpn: null });

  assert.ok(descriptionPt.length > 300);
  assert.equal(data?.description, descriptionPt);
  assert.equal(data?.sku, undefined);
  assert.equal(data?.mpn, undefined);
});

test("keeps the complete editorial freight condition in meta and social previews", () => {
  const description = "Entrega para todo o Brasil. O pagamento no site inclui somente os produtos; o frete é calculado e cobrado separadamente após sua aprovação.";
  const metadata = storefrontMetadata({ title: "Entrega", description, path: "/entrega" });

  assert.ok(description.length > META_DESCRIPTION_MAX_LENGTH);
  assert.equal(metadata.description, description);
  assert.equal(metadata.openGraph?.description, description);
  assert.equal(metadata.twitter?.description, description);
  assert.equal(metadata.title, "Entrega");
});

test("a package over the order limit never reads as available", () => {
  const description = productMetaDescription({ ...sampleProduct, baseBoxPieces: 2_147_483_648, baseBoxPriceCents: 1200000 });
  assert.match(description, /\bindisponível para pedido\b/i);
  assert.doesNotMatch(description, /\bdisponível para pedido\b/i);
});

test("catalog introductions keep complete purchasing and delivery instructions for long names", () => {
  for (const name of ["Lovely by Face Beautifull", "Melanina by Phallebeauty", "Max Love Studio"]) {
    const intro = brandIntroText(name, 48);
    assert.ok(intro.includes(name));
    assert.match(intro, /R\$ 500,00 e consulte a entrega por CEP\.$/);
  }
  assert.match(categoryIntroText("Olhos e Sobrancelhas", 871), /R\$ 500,00 e suporte para montar reposição\.$/);
  assert.match(categoryIntroText("Todas as categorias", 2567, true), /atendimento para lojistas\.$/);
});

test("reviewed product volumes change only the matched Product JSON-LD property", () => {
  const entries = Object.entries(reviewedProductVolumes);
  assert.equal(entries.length, 1393);
  assert.equal(entries.filter(([, entry]) => entry.replacement === null).length, 1072);

  const volumeProperty = (data: ReturnType<typeof productJsonLd>) =>
    data?.additionalProperty.find((entry) => entry.name === "Volume");

  for (const [slug, entry] of entries) {
    const product = {
      ...sampleProduct,
      slug,
      name: entry.name,
      brand: { ...sampleProduct.brand, slug: entry.brandSlug },
      volume: entry.original,
      weightGrams: 950
    };
    const data = productJsonLd(product);
    // This reviewed volume is retained for reopening, but no offer is valid during the hold.
    if (slug === "fenzza-base-liquida-una-bf07" || slug === "amor-anjo-po-de-banana-8aeeca01") {
      assert.equal(data, null);
      assert.equal(productJsonLd({ ...product, volume: "unreviewed volume" }), null);
      assert.equal(product.volume, entry.original);
      assert.equal(product.weightGrams, 950);
      continue;
    }
    assert.ok(data, slug);
    const content = data.additionalProperty.find((property) => property.name === "Conteúdo líquido");
    if ("netContent" in entry && entry.netContent) {
      assert.equal(content?.value, entry.replacement, slug);
      assert.match(String(entry.replacement), /\bg\b/, slug);
      assert.equal(volumeProperty(data), undefined, slug);
    } else if (entry.replacement === null) {
      assert.equal(volumeProperty(data), undefined, slug);
    } else {
      assert.equal(volumeProperty(data)?.value, entry.replacement, slug);
    }

    assert.equal(data.additionalProperty.filter((p) => ["Volume", "Conteúdo líquido"].includes(p.name)).length,
      entry.replacement === null ? 0 : 1, slug);
    if ("additionalNames" in entry) {
      for (const exactName of entry.additionalNames) {
        const variant = { ...product, name: exactName };
        const matched = productJsonLd(variant);
        assert.ok(matched);
        assert.equal(volumeProperty(matched), undefined);
        assert.equal(matched.additionalProperty.find(p => p.name === "Conteúdo líquido")?.value,
          entry.replacement ?? undefined);
        assert.equal(volumeProperty(productJsonLd({ ...variant, promotionEnabled: true }))?.value, entry.original);
        assert.equal(volumeProperty(productJsonLd({ ...variant, name: exactName + " (new)" }))?.value, entry.original);
      }
    }

    const baseline = productJsonLd({ ...product, volume: "unreviewed volume" });
    assert.ok(baseline, slug);
    const withoutVolume = (row: NonNullable<typeof data>) => ({
      ...row,
      additionalProperty: row.additionalProperty.filter((property) => !["Volume", "Conteúdo líquido"].includes(property.name))
    });
    assert.deepEqual(withoutVolume(data), withoutVolume(baseline), slug);
    assert.equal(volumeProperty(baseline)?.value, "unreviewed volume", slug);

    assert.equal(volumeProperty(productJsonLd(product, "unreviewed-canonical"))?.value, entry.original, slug);
    assert.equal(volumeProperty(productJsonLd({ ...product, slug: "unreviewed-slug" }, slug))?.value, entry.original, slug);
    assert.equal(volumeProperty(productJsonLd({ ...product, slug: "unreviewed-slug" }))?.value, entry.original, slug);
    assert.equal(volumeProperty(productJsonLd({ ...product, name: `${product.name} – variant` }))?.value, entry.original, slug);
    assert.equal(volumeProperty(productJsonLd({ ...product, brand: { ...product.brand, slug: "other-brand" } }))?.value, entry.original, slug);
    const promoted = { ...product, promotionEnabled: true };
    const promotedData = productJsonLd(promoted);
    assert.ok(promotedData, slug);
    if (slug === "marca-nao-informada-escova-de-massagem-facial-e-corporal-curva-lb03-16") {
      assert.equal(entry.original, "8 cm");
      assert.equal(volumeProperty(promotedData), undefined);
      const changed = productJsonLd({ ...promoted, volume: "9 cm" });
      assert.ok(changed);
      assert.equal(volumeProperty(changed)?.value, "9 cm");
      assert.deepEqual(withoutVolume(promotedData), withoutVolume(changed));
    } else {
      assert.equal(volumeProperty(promotedData)?.value, entry.original, slug);
    }
    assert.equal(product.volume, entry.original, slug);
    assert.equal(product.weightGrams, 950, slug);
  }
});

test("LN05067 keeps its reference and WhatsApp inquiry in the search description", () => {
  const product = { ...sampleProduct, slug: "lua-neve-kit-corretivo-liquido-e-lapis-corretivo-professional-2-em-1-ln05067-ded3bbea",
    name: "Lua & Neve Kit corretivo líquido e lápis corretivo Professional 2 em 1 LN05067", brand: { ...sampleProduct.brand, name: "Lua&Neve" } };
  const summary = productMetaDescription(product);
  assert.ok(summary.length <= META_DESCRIPTION_MAX_LENGTH);
  assert.match(summary, /LN05067.*WhatsApp/);
  assert.doesNotMatch(summary, /R\$/);
  assert.equal(productJsonLd(product), null);
});
