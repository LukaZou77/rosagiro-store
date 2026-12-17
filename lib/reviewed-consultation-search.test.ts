import assert from "node:assert/strict";
import test from "node:test";
import type { CatalogProduct } from "./catalog";
import copy from "./reviewed-consultation-search.json";
import { consultationSignature, reviewedSearchMetadata } from "./reviewed-search-metadata";

const generic = "Confirme estoque, preço e quantidade por embalagem pelo WhatsApp.";

test("consultation descriptions identify one item and preserve the inquiry conditions", () => {
  const unique = new Set<string>();
  for (const [slug, { source, description }] of Object.entries(copy)) {
    assert.match(source, /^[a-f0-9]{64}$/);
    assert.ok(description.length <= 130 && description !== generic, slug);
    assert.equal(description, description.trim());
    for (const term of [/estoque/i, /preço/i, /por embalagem/i, /WhatsApp/]) assert.match(description, term);
    assert.doesNotMatch(description, /R\$|disponível|[Mm]arca não informada|[Mm]arcasdiversas/);
    assert.ok(!unique.has(description), slug);
    unique.add(description);
  }
});

test("a changed listing never inherits an old summary or overrides a new offer", () => {
  const slug = Object.keys(copy)[0];
  const product = {
    slug, active: true, id: "replacement", name: "Other", brand: { name: "Other" },
    category: { slug: "rosto" }, image: "other.jpg", gallery: [], skus: []
  } as unknown as CatalogProduct;
  const sig = consultationSignature(product);
  for (const change of [{ name: "Different" }, { slug: "unknown" }, { volume: "100 ml" },
    { image: "new.jpg" }, { descriptionPt: "edited" }, { gallery: ["different"] }, { mpn: "ABC" },
    { skus: [{ code: "A", active: true }] }, { stockStatus: "updated" }]) {
    assert.notEqual(consultationSignature({ ...product, ...change } as CatalogProduct), sig);
  }
  for (const description of [generic, "New terms", "Disponível para pedido"]) {
    for (const change of [{}, { promotionEnabled: true }, { promotionPackagePriceCents: 499 }, { active: false }]) {
      assert.deepEqual(reviewedSearchMetadata({ ...product, ...change }, "Title", description), { title: "Title", description });
    }
  }
});
