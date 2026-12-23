import assert from "node:assert/strict";
import test from "node:test";
import type { CatalogProduct } from "./catalog";
import photos from "./product-copy-reviewed-data.json";
import snippets from "./reviewed-search-snippets.json";
import { reviewedSearchMetadata } from "./reviewed-search-metadata";
import { META_DESCRIPTION_MAX_LENGTH, productMetaDescription } from "./seo";

const reviewed = new Map(Object.entries(photos));

test("ten reviewed search results preserve the live package price, order status and minimum", () => {
  assert.equal(Object.keys(snippets).length, 10);
  const titles = new Set<string>();
  for (const [slug, row] of Object.entries(snippets)) {
    const source = reviewed.get(slug);
    assert.ok(source && source.mpn);
    const product = {
      slug, active: true, name: source.name, mpn: source.mpn, brand: { name: row.brand }, volume: row.volume,
      image: source.image, gallery: [source.image], descriptionPt: "", skus: [], stockStatus: "Em estoque",
      baseBoxPieces: row.qty, baseBoxPriceCents: row.qty * 1200, priceCents: 1200
    } as unknown as CatalogProduct;
    const title = product.name.toLowerCase().includes(row.brand.toLowerCase())
      ? product.name : `${product.name} | ${row.brand}`;
    const description = productMetaDescription(product);
    const result = reviewedSearchMetadata(product, title, description);
    assert.equal(result.title, row.title);
    assert.ok(!titles.has(result.title));
    titles.add(result.title);
    assert.ok(result.description.length <= META_DESCRIPTION_MAX_LENGTH);
    assert.ok((result.title + result.description).includes(source.mpn));
    assert.ok(result.description.startsWith(row.lead + ". "));
    const terms = description.slice(description.indexOf("R$"));
    assert.ok(result.description.endsWith(terms.replace("por embalagem", `por embalagem com ${row.qty} ${row.unit}`)));
    const changed = description.replace("500,00", "650,00").replace(/R\$ [\d.]+,\d{2}/, "R$ 321,00");
    const next = reviewedSearchMetadata(product, title, changed);
    assert.match(next.description, /R\$ 321,00 por embalagem com .*Pedido mínimo R\$ 650,00\.$/);

    for (const diff of [
      { active: false }, { slug: "different" }, { name: "new" }, { mpn: null }, { gtin: "123" },
      { volume: "99 ml" }, { brand: { name: "other" } }, { image: "other", gallery: ["other"] },
      { gallery: [] }, { skus: [{ active: true }] }, { promotionEnabled: true }, { promotionPackagePriceCents: 123 },
      { baseBoxPieces: row.qty + 1 }, { descriptionPt: "updated" }, { stockStatus: "Sob consulta" }
    ]) {
      assert.deepEqual(reviewedSearchMetadata({ ...product, ...diff } as CatalogProduct, title, description), { title, description });
    }
    for (const other of ["Consulte pelo WhatsApp.", description.replace(/disponível/i, "indisponível"), description + " Outra condição."]) {
      assert.deepEqual(reviewedSearchMetadata(product, title, other), { title, description: other });
    }
    assert.deepEqual(reviewedSearchMetadata(product, "New", description), { title: "New", description });
  }
});
