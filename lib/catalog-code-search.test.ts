import assert from "node:assert/strict";
import test from "node:test";
import { legacyCodeTarget, catalogCodeTerms, promotionVariantSlugs } from "./catalog-code-search";

test("the retired Lovely Pitaya code finds FB478 without dropping other variant suffixes", () => {
  for (const code of ["FB478-U", "fb478u", "FB478 U"]) {
    assert.deepEqual(catalogCodeTerms(code), catalogCodeTerms("FB478"));
  }
  assert.equal(catalogCodeTerms("FB480-U")?.compact, "fb480u");
  assert.equal(catalogCodeTerms("FB478-U2")?.compact, "fb478u2");
});

test("the promotion parent lookup is limited to the three verified LR-F2016 colours", () => {
  const slugs = [
    "base-liquida-matte-love-rain-cover-up-lr-f2016-cor-01",
    "base-liquida-matte-love-rain-cover-up-lr-f2016-cor-02",
    "base-liquida-matte-love-rain-cover-up-lr-f2016-cor-06"
  ];
  assert.deepEqual(promotionVariantSlugs("LR-F2016"), slugs);
  assert.deepEqual(promotionVariantSlugs(" lr-f2016 "), slugs);
  for (const query of ["", "LR-F2016-1", "LR-F2016-2", "LR-F2016-6", "LR-F2016-3", "LR-F20160", "LB03-16", "Love Rain"]) {
    assert.equal(promotionVariantSlugs(query), undefined, query);
  }
});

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

test("confirmed retired references remain discoverable without accepting sibling suffixes", () => {
  const target = (q: string) => legacyCodeTarget.get(catalogCodeTerms(q)?.compact ?? "");
  assert.ok(target("G315551374")?.endsWith("-dl0836"));
  assert.ok(target("RR-R5300-2")?.endsWith("rr-b5300-2"));
  assert.ok(target("HB M604G-1")?.includes("grupos-1-e-2"));
  assert.ok(target("7898451960324")?.endsWith("-60324"));
  assert.ok(target("7898451967699")?.endsWith("-67699"));
  assert.ok(target("PK102")?.endsWith("-pk102"));
  for (const query of ["G315551374-2", "RR-R5300-1", "HB M604G-3", "7898451960325"]) {
    assert.equal(target(query), undefined);
  }
});
