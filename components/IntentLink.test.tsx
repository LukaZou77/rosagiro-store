import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { IntentLink } from "./IntentLink";

test("catalog links remain crawlable before hydration with query parameters and accessible labels", () => {
  const html = renderToStaticMarkup(
    <IntentLink href="/categoria/all?q=batom&page=2" aria-label="Ir para a página 2" aria-current="page">
      2
    </IntentLink>
  );
  assert.match(html, /<a [^>]*href="\/categoria\/all\?q=batom&amp;page=2"/);
  assert.match(html, /aria-label="Ir para a página 2"/);
  assert.match(html, /aria-current="page"/);
  assert.match(html, />2<\/a>/);
});

test("product links keep their original URL, name and hit area without JavaScript", () => {
  const html = renderToStaticMarkup(
    <IntentLink href="/produto/batom" className="product-card-title" title="Batom">
      <h3>Batom</h3>
    </IntentLink>
  );
  assert.match(html, /<a [^>]*href="\/produto\/batom"/);
  assert.match(html, /class="product-card-title"/);
  assert.match(html, /title="Batom"/);
  assert.match(html, /<h3>Batom<\/h3><\/a>/);
});
