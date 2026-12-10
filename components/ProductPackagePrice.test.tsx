import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ProductPackagePrice } from "./ProductPackagePrice";
import { productCardPricing } from "../lib/product-wholesale";

test("renders the supplied package total with a separate unit reference", () => {
  const html = renderToStaticMarkup(
    <ProductPackagePrice packagePriceCents={32850} packagePieces={36} unitPriceCents={913} />
  );

  assert.match(html, /Total da embalagem/);
  assert.match(html, /R\$\s*328,50/);
  assert.match(html, /36 unidades/);
  assert.match(html, /aprox\. R\$\s*9,13 por unidade/);
  assert.doesNotMatch(html, /R\$\s*328,68/);
});

test("does not invent package pricing when the helper result is unavailable", () => {
  assert.equal(
    renderToStaticMarkup(
      <ProductPackagePrice packagePriceCents={null} packagePieces={36} unitPriceCents={913} />
    ),
    ""
  );
});

test("product buying surfaces obtain package totals from the wholesale helper", () => {
  const page = readFileSync(new URL("../app/produto/[slug]/page.tsx", import.meta.url), "utf8");
  const card = readFileSync(new URL("./ProductCard.tsx", import.meta.url), "utf8");

  assert.match(page, /productWholesalePackagePriceCents\(product\)/);
  assert.match(card, /productCardPricing\(product\)/);
  const cardPrice = productCardPricing({
    priceCents: 913,
    baseBoxPriceCents: 26280,
    baseBoxPieces: 36,
    wholesalePackage: "Embalagem fechada com 36 unidades: R$ 328,50."
  });
  assert.deepEqual(cardPrice.package, { pieces: 36, priceCents: 32850 });
  assert.equal(cardPrice.displayPriceCents, 913);
  assert.doesNotMatch(page, /displayPrice\s*\*\s*packagePieces/);
  assert.doesNotMatch(card, /displayPrice\s*\*\s*packagePieces/);
});
