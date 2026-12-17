import assert from "node:assert/strict";
import test from "node:test";
import { isMissingBrand, isStorefrontBrand, productDisplayName, publicBrandName } from "./display-text";

test("only the missing brand is excluded from the directory, filter and sitemap", () => {
  for (const name of ["Marca não informada", " MARCA NAO INFORMADA ", "marca-nao-informada", "Marca na\u0303o informada"]) {
    assert.equal(isMissingBrand(name), true);
    assert.equal(isStorefrontBrand({ name, slug: "other" }), false);
    assert.equal(publicBrandName(name), "");
  }
  assert.equal(isStorefrontBrand({ name: "other", slug: "marca-nao-informada" }), false);
  assert.equal(isStorefrontBrand({ name: "Sweet", slug: "sweet" }), true);
  assert.equal(publicBrandName("Sweet Woman"), "Sweet Woman");
  assert.equal(productDisplayName("Marca não informada - Paleta 01", "MEDECOO"), "Paleta 01");
  assert.equal(productDisplayName("Marca não informada: Paleta 01"), "Paleta 01");
  assert.equal(productDisplayName("Sweet Paleta 01", "Sweet"), "Sweet Paleta 01");
});
