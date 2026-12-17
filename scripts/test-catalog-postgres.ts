import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setImmediate } from "node:timers/promises";
import test from "node:test";

const url = process.env.RG_CATALOG_POSTGRES_TEST_URL;

test("transactional price filters preserve card relations without queuing concurrent pg queries", {
  skip: !url && "Requires the isolated loopback checkout test database"
}, async () => {
  const db = new URL(url!);
  assert.deepEqual([db.protocol, db.hostname, db.port, db.username, db.pathname, db.search, db.hash],
    ["postgresql:", "127.0.0.1", "55480", "rg_checkout_test", "/rg_checkout_test", "", ""]);
  process.env.DATABASE_URL = url;
  const { prisma } = await import("@/lib/db-client");
  const { getProductPage } = await import("@/lib/catalog");
  const key = randomUUID();
  const ids = [key + "-a", key + "-b"];
  const warnings: string[] = [];
  const onWarning = (w: Error) => {
    if (w.message.includes("Calling client.query() when the client is already executing")) warnings.push(w.message);
  };
  process.on("warning", onWarning);
  try {
    await prisma.$transaction([
      prisma.category.create({ data: { id: key, slug: key, label: "Teste", note: "" } }),
      prisma.brand.createMany({ data: ids.map(id => ({
        id, slug: id, name: id, logo: "", origin: "BR", descriptionPt: ""
      })) }),
      prisma.product.createMany({ data: ids.map((id, i) => ({
        id, slug: id, brandId: id, categoryId: key, name: id, subcategory: "Teste",
        priceCents: 250 + 100 * i, baseBoxPriceCents: 2500 + 1000 * i, baseBoxPieces: 10,
        wholesalePackage: "Embalagem fechada com 10 unidades", image: "/brand/rosagiro-og.png",
        descriptionPt: "", skinType: "", finish: "", volume: "", rating: 0, reviewCount: 0,
        stockStatus: "Em estoque", featuredRank: i
      })) }),
      prisma.inventory.create({ data: { productId: ids[0], quantity: 0 } }),
      prisma.productSku.createMany({ data: ["C", "B", "A"].map((code, i) => ({
        productId: ids[0], code, name: code, quantity: i, active: i !== 1, sortOrder: i === 2 ? 1 : 0
      })) })
    ]);
    const options = { categorySlug: key };
    const ordinary = await getProductPage(options);
    const sorted = await getProductPage({ ...options, sort: "price-desc" });
    assert.deepEqual(sorted.products, [...ordinary.products].reverse());
    assert.deepEqual(sorted.products.map(p => p.brand.slug), [...ids].reverse());
    assert.deepEqual(sorted.products.map(p => p.inventory), [null, { quantity: 0 }]);
    assert.deepEqual(sorted.products.map(p => p.skus.map(s => s.code)), [[], ["B", "C", "A"]]);
    const filtered = await getProductPage({ ...options, priceRange: "1-5", pageSize: 1, page: 2 });
    assert.deepEqual(filtered.products, [ordinary.products[1]]);
    assert.equal(filtered.total, 2);
    const empty = await getProductPage({ ...options, priceRange: "25-plus" });
    assert.equal(empty.total, 0);
    await setImmediate();
    assert.deepEqual(warnings, []);
  } finally {
    process.off("warning", onWarning);
    try {
      await prisma.$transaction([
        prisma.product.deleteMany({ where: { categoryId: key, id: { in: ids } } }),
        prisma.brand.deleteMany({ where: { id: { in: ids } } }),
        prisma.category.deleteMany({ where: { id: key } })
      ]);
    } finally {
      await prisma.$disconnect();
    }
  }
});
