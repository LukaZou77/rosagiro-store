import assert from "node:assert/strict";
import test from "node:test";
import { catalogCodeTerms } from "./catalog-code-search";

test("normalizes only code separators and casing, preserving the full variant code", () => {
  const terms = catalogCodeTerms("  hB–M 301-01  ");
  assert.equal(terms?.compact, "hbm30101");
  assert.equal(terms?.query, "hB–M 301-01");
  assert.ok(terms?.titlePattern);
  assert.equal(catalogCodeTerms("AB.123")?.compact, "ab.123");
  assert.equal(catalogCodeTerms("AB-123")?.compact, "ab123");
});

test("keeps alphabetic SKU lookups while limiting title fallback to code-shaped input", () => {
  for (const text of ["Batom", "Serum 10ml", "Serum 10 ml", "Gloss 3 g", "Batom líquido"]) {
    assert.ok(!catalogCodeTerms(text)?.titlePattern, text);
  }
  assert.equal(catalogCodeTerms("Ab-C")?.compact, "abc");
  assert.ok(catalogCodeTerms("HBM301")?.titlePattern);
  assert.ok(catalogCodeTerms("HB M 301")?.titlePattern);
});
