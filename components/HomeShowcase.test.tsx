import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { HomeShowcase } from "./HomeShowcase";

const links = ["produto-a", "produto-b", "produto-c"].map((slug) =>
  <a key={slug} href={`/produto/${slug}`}>{slug}</a>
);

test("featured links are in the initial HTML in the original order, with responsive static visibility", () => {
  const html = renderToStaticMarkup(<HomeShowcase>{links}</HomeShowcase>);
  assert.deepEqual(Array.from(html.matchAll(/href="([^"]+)"/g), (match) => match[1]), links.map((link) => link.props.href));
  assert.doesNotMatch(html, /\binert=|\bdata-carousel=/);
  assert.equal(html.match(/data-active="true"/g)?.length, 1);
  assert.equal(html.match(/aria-pressed="true"/g)?.length, 1);
  assert.match(html, /Destaque anterior/);
  assert.match(html, /Próximo destaque/);
});

test("a single featured item remains a crawlable link without empty controls", () => {
  const html = renderToStaticMarkup(<HomeShowcase>{links[0]}</HomeShowcase>);
  assert.match(html, /href="\/produto\/produto-a"/);
  assert.doesNotMatch(html, /<button|inert=/);
});

test("card and detail pass the original package price into the purchase control", () => {
  const card = readFileSync(new URL("./ProductCard.tsx", import.meta.url), "utf8");
  const detail = readFileSync(new URL("../app/produto/[slug]/page.tsx", import.meta.url), "utf8");
  assert.match(card, /<AddToCartButton[\s\S]*?expectedPriceCents=\{displayedPackage\?\.priceCents\}/);
  assert.match(detail, /<AddToCartButton[\s\S]*?expectedPriceCents=\{packagePriceCents\}/);
});
