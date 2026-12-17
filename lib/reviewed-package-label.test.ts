import assert from "node:assert/strict";
import test from "node:test";
import { reviewedPackageDescription, reviewedPackageLabel } from "./reviewed-package-label";
import { isStoreSalesLot, salesTermsForDisplay } from "./store-sales-lot";
import terms from "./reviewed-package-terms.json";

test("display terms require the reviewed listing, pack, amount and unit marker", () => {
  const keys = Object.keys(terms);
  assert.equal(keys.length, 404);
  assert(!keys.some(s => s.includes("lr-f2016") || s.includes("lb03-16")));
  for (const [slug, [qty, cents]] of Object.entries(terms)) {
    const amount = (cents / 100).toFixed(2).replace(".", ",");
    const prefix = "Unidade de venda: unidade. ";
    const original = { slug, wholesalePackage: prefix + "Caixa com " + qty + " unidades: R$ " + amount + "." };
    const text = reviewedPackageLabel(original, qty, cents);
    assert.equal(text, "Venda por embalagem de " + qty + " unidades. O preço unitário é apenas uma referência.");
    assert.equal(reviewedPackageLabel({ slug, wholesalePackage: prefix + "Pacote com " + qty + " unidades." }, qty, cents), text);
    assert.equal(reviewedPackageLabel({ slug, wholesalePackage: prefix + "Caixa: " + qty + " unidades; preço da embalagem R$ " + amount + "." }, qty, cents), text);
    assert.equal(reviewedPackageLabel(original, qty + 1, cents), null);
    assert.equal(reviewedPackageLabel(original, qty, cents + 1), null);
    assert.equal(reviewedPackageLabel({ ...original, slug: "different" }, qty, cents), null);
    assert.equal(reviewedPackageLabel({ slug, wholesalePackage: original.wholesalePackage + " Novo lote." }, qty, cents), null);
    assert.equal(reviewedPackageLabel({ slug, wholesalePackage: original.wholesalePackage.replace(amount, "0,01") }, qty, cents), null);
  }
});

test("the three reviewed five-unit selling lots do not change other packs", () => {
  for (const [slug, total] of [
    ["alleva-body-splash-coconut-candy-al5006", 4250],
    ["alleva-body-splash-love-mist-al5007", 4250],
    ["body-splash-face-beautiful-bella-100ml-7908353616363", 3100]
  ] as const) {
    const lot = { slug, packagePieces: 5, packagePriceCents: total };
    assert(isStoreSalesLot(lot));
    assert(!isStoreSalesLot({ ...lot, packagePieces: 12 }));
    assert(!isStoreSalesLot({ ...lot, packagePriceCents: total + 1 }));
    assert.equal(salesTermsForDisplay(slug, "Unidade de venda: unidade. Lote com 5 unidades.", 5, total), "Lote com 5 unidades.");
  }
});

test("remove the duplicate marker in the product copy without touching unrelated text or promotions", () => {
  const p = {
    slug: "curvador-de-cilios-com-cabo-de-flor-la-bella-lb10-90",
    descriptionPt: "Unidade de venda: unidade. Curvador de cílios.",
    wholesalePackage: "Unidade de venda: unidade. Pacote com 12 unidades.",
    baseBoxPieces: 12, baseBoxPriceCents: 5400
  };
  assert.equal(reviewedPackageDescription(p), "Curvador de cílios.");
  assert.equal(reviewedPackageDescription({ ...p, promotionEnabled: true }), p.descriptionPt);
  assert.equal(reviewedPackageDescription({ ...p, baseBoxPriceCents: 5500 }), p.descriptionPt);
  assert.equal(reviewedPackageDescription({ ...p, slug: "other" }), p.descriptionPt);
});
