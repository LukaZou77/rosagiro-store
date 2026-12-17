import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { retiredProductRoutes } from "./catalog-redirects";
import reviewed from "./product-copy-reviewed-data.json";

const alias = "paleta-de-sombra-glitter-12-cores-vivai-2172-1-1";
const canonical = "vivai-estojo-de-glitter-12-cores-2172-1-1";
const original = [
  { slug: alias, descriptionPt: "Wholesale terms", active: true, updatedAt: new Date(0), priceCents: 670, baseBoxPieces: 24, baseBoxPriceCents: 16080, brand: { name: "ViVai" } },
  { slug: canonical, descriptionPt: "", active: true, updatedAt: new Date(0), priceCents: 670, baseBoxPieces: 24, baseBoxPriceCents: 16080, brand: { name: "ViVai" } }
].map(row => ({ ...row, image: "/photo.jpg", name: "Produto", mpn: "MP1" }));
type ProductFixture = Omit<(typeof original)[number], "mpn"> & { mpn: string | null };
let rows: ProductFixture[] = original;

mock.module(pathToFileURL(resolve(import.meta.dirname, "db.ts")).href, {
  namedExports: {
    prisma: {
      product: {
        findMany: async (query: { where: { OR?: Array<{ slug?: { in: string[] } }> } }) => {
          const explicitSlugs = query.where.OR?.flatMap((filter) => filter.slug?.in || []) || [];
          return rows.filter((row) => row.descriptionPt || explicitSlugs.includes(row.slug));
        }
      }
    }
  }
});

const { productSitemapEntries, sitemapIndexXml } = await import("./sitemaps");

test("lists child sitemaps without a fabricated modification time", () => {
  const xml = sitemapIndexXml(["/sitemaps/static.xml", "/sitemaps/products.xml"]);

  assert.match(xml, /<loc>[^<]+\/sitemaps\/static\.xml<\/loc>/);
  assert.match(xml, /<loc>[^<]+\/sitemaps\/products\.xml<\/loc>/);
  assert.doesNotMatch(xml, /<lastmod>/);
});

test("includes the verified canonical source page even without a legacy description", async () => {
  const entries = await productSitemapEntries();
  assert.equal(entries.length, 1);
  assert.ok(entries[0].url.endsWith(`/produto/${canonical}`));
  assert.ok(!entries.some((entry) => entry.url.endsWith(`/produto/${alias}`)));
});

test("resolves the real canonical target before applying the photo gate", async (t) => {
  t.after(() => { rows = original; });
  const [source, target] = original;
  rows = [source, { ...target, image: "" }];
  assert.deepEqual(await productSitemapEntries(), []);
  rows = [source];
  assert.ok((await productSitemapEntries())[0].url.endsWith(source.slug));
  rows = [source, { ...target, baseBoxPieces: 6 }];
  assert.equal((await productSitemapEntries()).length, 2);
  rows = retiredProductRoutes.map(route => ({ ...source, slug: route.from }));
  assert.deepEqual(await productSitemapEntries(), []);
});

test("includes only the exact reviewed item while the source image and reference match", async (t) => {
  t.after(() => { rows = original; });
  const [slug, source] = Object.entries(reviewed)[0];
  const row = { ...original[0], ...source, slug, descriptionPt: "" };
  rows = [row];
  const [entry] = await productSitemapEntries();
  assert.ok(entry.url.endsWith(slug));
  assert.equal(entry.lastModified, undefined);
  rows = [{ ...row, image: "other" }, { ...row, mpn: "other" }, { ...row, name: "other" }, { ...row, priceCents: 0 }];
  assert.deepEqual(await productSitemapEntries(), []);
  rows = [{ ...row, image: "other", descriptionPt: "Merchant update" }];
  assert.equal((await productSitemapEntries()).length, 1);
});

test("an item reviewed without an MPN requires the same image and still-empty MPN", async (t) => {
  t.after(() => { rows = original; });
  const example = Object.entries(reviewed).find(([, item]) => item.mpn === null);
  assert.ok(example);
  const [slug, source] = example;
  const row = { ...original[0], ...source, slug, descriptionPt: "" };
  rows = [row];
  assert.equal((await productSitemapEntries()).length, 1);
  rows = [{ ...row, mpn: "new-reference" }, { ...row, image: "/replacement.jpg" }];
  assert.deepEqual(await productSitemapEntries(), []);
});
