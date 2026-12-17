import sameOptionLots from "./same-option-lots.json";
import assert from "node:assert/strict";
import test from "node:test";
import { boxParent, referenceBoxes, resolveBox } from "./catalog-boxes";

const product = {
  id: "rgdrive_678c6dce81819132ddb0ea79", slug: "lapis-para-olhos-com-apontador-popflash-la3001",
  name: "Lápis", image: "parent", active: true, priceCents: 120, baseBoxPriceCents: null, baseBoxPieces: 12,
  stockStatus: "Sob consulta",
  skus: [
    { id: "rgsku_9476a36cc30e0396b4f8469c", code: "LA3001-A", name: "Preto", active: true, priceCents: 120,
      image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1vNlt-8WGowHDB-H-cOmTO09HG2e997jz/258f6a38bb693f5c2135607ca5cef9e69e356375801b50e831cf7955356dd8ef.jpg" },
    { id: "rgsku_533eda482e871e4cf08ebfd3", code: "LA3001-B", name: "Marrom", active: true, priceCents: 120,
      image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1dYRnacB6M2ED5s9q27QgkDfQylJIk3de/7d28889e88fb6a163fa06d9df58f4a3d1d2aa089669329724984150a9cd96edb.jpg" }
  ]
};
const key = product.slug + "#ref-la3001-a";

test("an exact reference uses the verified image, SKU and sealed-box total", () => {
  assert.equal(boxParent(key), product.slug);
  const line = resolveBox(key, product);
  assert.equal(line?.sku?.code, "LA3001-A");
  assert.equal(line?.product.image, product.skus[0].image);
  assert.equal(line?.product.baseBoxPriceCents, 1440);
  assert.equal(line?.product.baseBoxPieces, 12);
  assert.equal(product.baseBoxPriceCents, null);
});

test("the confirmed brown variant has its own SKU and 12-piece display without affecting black", () => {
  const brown = product.slug + "#ref-la3001-b";
  assert.equal(referenceBoxes(product)?.available.length, 2);
  const line = resolveBox(brown, product);
  assert.equal(line?.sku?.id, product.skus[1].id);
  assert.equal(line?.product.baseBoxPriceCents, 1440);
  assert.equal(line?.product.baseBoxPieces, 12);
  assert.equal(line?.product.image, "/catalog/confirmed/la3001-b.svg");
  const drift = { ...product, skus: [product.skus[0], { ...product.skus[1], image: "different" }] };
  assert.equal(resolveBox(brown, drift), null);
  assert.equal(resolveBox(key, drift)?.sku?.code, "LA3001-A");
});

test("Labranche pack confirmation blocks both historical and formerly priced options", () => {
  const wipes = {
    ...product, slug: "lencos-demaquilantes-25-unidades-labranche", id: "rgdrive_e970b4cca0b40de3d15cf536",
    priceCents: 480, baseBoxPieces: null, name: "Labranche", skus: [
      { id: "rgsku_68422173055189c984dd6531", name: "Uva", code: "LA3120", active: true, priceCents: 480,
        image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1_Xpnt5GcaSJh47TkyygB0X7q76fU0TAk/25054c011f38fb8d58a383c49573385b38fcfd912b0dc55e98023f4107b8fff8.jpg" },
      { id: "rgsku_729ce829ddd68561e6183770", name: "Vitamina C", code: "LA3117", active: true, priceCents: 480,
        image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1RCmyPe1W4j-oCgDhxuCDOVfPBZ3z13PD/57b29e9bee3ce51cfc18dd4a6bd414b2695799659ceb45d54073443b3c48a1fe.jpg" },
      { id: "rgsku_c3f5c06d4c001b85ae04c376", name: "Rosa Mosqueta", code: "LA3119", active: true, priceCents: 480,
        image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1X3n9bsGPdUe4tgTYhr6bXNKmwp7OfSCp/df1e81ad57147cd50127c6ff4ee2091fc87e55b8fa89001486480f231ea2200b.jpg" }
    ]
  };
  const references = referenceBoxes(wipes);
  assert.equal(references, null);
  const grape = wipes.slug + "#ref-la3120";
  assert.equal(resolveBox(grape, wipes), null);
  for (const key of ["la3117", "la3119", "la3121", "la3122", "other"]) {
    assert.equal(resolveBox(wipes.slug + "#ref-" + key, wipes), null);
  }
  assert.equal(resolveBox(grape, { ...wipes, promotionEnabled: true }), null);
});

test("unknown keys cannot inherit another SKU's price", () => {
  assert.equal(resolveBox(key + "-unknown", product), null);
  assert.equal(resolveBox(key, { ...product, slug: "other" }), null);
});

test("changes to supplier evidence or promotion status invalidate a previously quoted box", () => {
  for (const change of [{ promotionEnabled: true }, { promotionPackagePriceCents: 800 },
    { compareAtPriceCents: 1500 }, { active: false }, { priceCents: 140 }, { baseBoxPieces: 24 },
    { baseBoxPriceCents: 14400 }, { skus: [] }]) {
    assert.equal(resolveBox(key, { ...product, ...change }), null);
  }
  for (const change of [{ active: false }, { image: "different" }, { priceCents: 125 }, { id: "other" }]) {
    assert.equal(resolveBox(key, { ...product, skus: [{ ...product.skus[0], ...change }] }), null);
  }
});

test("printed groups keep distinct order codes without fabricating SKU foreign keys", () => {
  const lipstick = {
    id: "rgdrive_bdf53b6c11899141865cdcb5",
    slug: "batom-charm-lips-ruby-rose-hb-l6001",
    active: true,
    name: "Batom Charm Lips Ruby Rose HB-L6001",
    priceCents: 520,
    baseBoxPriceCents: 37440,
    baseBoxPieces: 72,
    stockStatus: "Em estoque",
    image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1tjR8ODF_iUUaDfsVvtflHaG5w1kNbyEV/23ae0c3b38d74bb317c23fe579cedfcc0240c2b3244ab283047bd829ba10bd3b.jpg",
    descriptionPt: "Batom Charm Lips Ruby Rose HB-L6001. Disponibilidade sob consulta.",
    wholesalePackage: "Caixa com 72 unidades: R$ 374,40.",
    skus: []
  };
  const groups = referenceBoxes(lipstick);
  assert.equal(groups?.units, 72);
  assert.equal(groups?.available.length, 2);
  for (const code of ["HB-L6001-G1", "HB-L6001-G2"]) {
    const key = lipstick.slug + "#ref-" + code.toLowerCase();
    const item = resolveBox(key, lipstick);
    assert.equal(item?.sku?.id, null);
    assert.equal(item?.sku?.code, code);
    assert.equal(item?.product.baseBoxPieces, 72);
    assert.equal(item?.product.baseBoxPriceCents, 37440);
    assert.equal(resolveBox(key, { ...lipstick, image: "changed" }), null);
    assert.equal(resolveBox(key, { ...lipstick, wholesalePackage: "new pack" }), null);
    assert.equal(resolveBox(key, { ...lipstick, promotionEnabled: true }), null);
    assert.equal(resolveBox(key, { ...lipstick, skus: product.skus }), null);
  }
  assert.equal(resolveBox(lipstick.slug + "#ref-hb-l6001-g3", lipstick), null);
});

test("eyeliner colors remain separate 48-piece boxes, including when one source changes", () => {
  const pen = {
    id: "rgdrive_49ab6901de229fd292de639b",
    slug: "sarah-s-beauty-caneta-delineadora-s3239",
    active: true,
    name: "Sarah's Beauty Caneta delineadora S3239",
    priceCents: 530,
    baseBoxPriceCents: 25440,
    baseBoxPieces: 48,
    stockStatus: "Sob consulta",
    image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1beBJdqZBCC4w4wrq8xRthxUgTIUg3qxx/8eaaa73bf29049b8ce2d173d648570ab707751d264c05a6e6ef0c20020eb3664.jpg",
    descriptionPt: "Caneta delineadora marrom Sarah's Beauty, modelo S3239M. Disponibilidade sob consulta.",
    wholesalePackage: "Caixa com 48 unidades: R$ 254,40.",
    skus: [
      {
        id: "rgsku_92fd5eff464cab714e4198b5",
        code: "S3239P",
        name: "Preto",
        priceCents: 530,
        active: true,
        image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1cunJqCbsYyKj5uQFIdIs-Nr8H2qOGTow/1a542d83b8ecd59e8132df30900c26037fe1d23140d08bdaa128ac14a8a4c317.jpg"
      },
      {
        id: "rgsku_a26085d0095bdbe3cec9c6b8",
        code: "S3239M",
        name: "Marrom",
        priceCents: 530,
        active: true,
        image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1beBJdqZBCC4w4wrq8xRthxUgTIUg3qxx/8eaaa73bf29049b8ce2d173d648570ab707751d264c05a6e6ef0c20020eb3664.jpg"
      }
    ]
  };
  const key = pen.slug + "#ref-s3239m";
  assert.equal(referenceBoxes(pen)?.units, 48);
  assert.equal(resolveBox(key, pen)?.sku?.name, "Marrom");
  assert.equal(resolveBox(key, pen)?.product.baseBoxPriceCents, 25440);
  assert.equal(resolveBox(key, pen)?.product.baseBoxPieces, 48);
  const changed = { ...pen, skus: pen.skus.filter(s => s.code !== "S3239M") };
  assert.equal(resolveBox(key, changed), null);
  assert.equal(resolveBox(pen.slug + "#ref-s3239p", changed)?.sku?.name, "Preto");
  assert.equal(resolveBox(key, { ...pen, baseBoxPieces: 12 }), null);
});

test("same-option lots preserve each choice, reject changed terms and never assign a fake database id", () => {
  const codes = new Set<string>();
  assert.equal(Object.keys(sameOptionLots).length, 18);
  for (const [slug, lot] of Object.entries(sameOptionLots)) {
    const parent = {
      ...product, id: lot.id, slug, priceCents: lot.price, stockStatus: "Em estoque",
      image: lot.parentImage, baseBoxPriceCents: lot.parentTotal, baseBoxPieces: 5,
      wholesalePackage: lot.wholesale, descriptionPt: lot.description, skus: []
    };
    const boxes = referenceBoxes(parent);
    assert.ok(boxes?.sameOption && boxes.storeLot);
    assert.equal(boxes.available.length, lot.choices.length);
    assert.equal(new Set(lot.choices.map(c => c.label)).size, lot.choices.length);
    for (const { code, label } of lot.choices) {
      const key = slug + "#ref-" + code.toLowerCase();
      assert.equal(boxParent(key), slug);
      const line = resolveBox(key, parent);
      assert.ok(line?.sku);
      assert.equal(line.sku.id, null);
      assert.equal(line.sku.name, label);
      assert.equal(line.product.baseBoxPriceCents, 5 * lot.price);
      assert.ok(line.product.name.includes(label));
      codes.add(code);
    }
    assert.equal(resolveBox(slug + "#ref-fake", parent), null);
    for (const change of [{ image: "" }, { promotionEnabled: true }, { baseBoxPieces: 12 },
      { baseBoxPriceCents: lot.price }, { wholesalePackage: "" }, { descriptionPt: "" }, { skus: product.skus }]) {
      assert.equal(referenceBoxes({ ...parent, ...change }), null);
    }
  }
  assert.equal(codes.size, 84);
});
