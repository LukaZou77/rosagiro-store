import test from "node:test";
import assert from "node:assert/strict";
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
  assert.equal("postalCode" in data.address, false);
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
