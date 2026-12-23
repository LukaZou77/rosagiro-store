import assert from "node:assert/strict";
import test from "node:test";
import { isisMousseLink } from "./isis-mousse-link";

const source = {
  slug: "mousse-de-limpeza-facial-isis-makeup-is1035",
  name: "Mousse de Limpeza Facial Isis Makeup IS1035",
  brand: { slug: "isis" },
  active: true
};
const target = {
  ...source,
  slug: "isis-mousse-de-limpeza-facial-acido-hialuronico-is104",
  name: "Isis Mousse de limpeza facial Ácido Hialurônico IS104"
};

test("link the precise IS104 reference from ISIS page one when IS1035 is listed", async () => {
  const href = await isisMousseLink("isis", 1, [source], async slug => {
    assert.equal(slug, target.slug);
    return target;
  });
  assert.equal(href, `/produto/${target.slug}`);
});

test("skip the lookup for unrelated pages, absent context and an existing IS104 card", async () => {
  let reads = 0;
  const load = async () => { reads++; return target; };
  assert.equal(await isisMousseLink("wonder-by-ruby-rose", 1, [source], load), null);
  assert.equal(await isisMousseLink("isis", 2, [source], load), null);
  for (const cards of [[], [target], [source, target], [{ ...source, active: false }], [{ ...source, name: "Outra" }]]) {
    assert.equal(await isisMousseLink("isis", 1, cards, load), null);
  }
  assert.equal(reads, 0);
});

test("omit a broken or unverified cross-reference without hiding the brand page", async () => {
  for (const result of [null, source, { ...target, name: "Outra" }, { ...target, active: false }, { ...target, brand: { slug: "outra" } }]) {
    assert.equal(await isisMousseLink("isis", 1, [source], async () => result), null);
  }
  assert.equal(await isisMousseLink("isis", 1, [source], async () => { throw new Error("unavailable"); }), null);
});
