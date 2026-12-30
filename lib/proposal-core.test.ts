import assert from "node:assert/strict";
import test from "node:test";
import {
  canUseProposal, isProposalToken, matchesProposal, proposalSummary, validateProposalLines
} from "./proposal-core";

const pack = {
  code: "A1", name: "Kit", brand: "Marca", image: "/kit.jpg",
  quantity: 6, packagePieces: 3, packagePriceCents: 30001
};

test("charges whole packs without multiplying the rounded unit price", () => {
  const summary = proposalSummary(validateProposalLines([pack]));
  assert.equal(summary.lines[0].priceCents, 10000);
  assert.equal(summary.lines[0].packageCount, 2);
  assert.equal(summary.lines[0].lineTotalCents, 60002);
  assert.equal(summary.totalCents, 60002);
});

test("requires whole packs, integer cents and a valid wholesale total", () => {
  for (const change of [
    { quantity: 7 }, { packagePieces: 0 }, { packagePriceCents: 30001.5 }
  ]) {
    assert.throws(() => validateProposalLines([{ ...pack, ...change }]), /quantidade/);
  }
  for (const change of [
    { quantity: 3 }, { quantity: 9000, packagePriceCents: 1000000 }
  ]) {
    assert.throws(() => validateProposalLines([{ ...pack, ...change }]), /limites/);
  }
});

test("rejects duplicate manual codes and duplicate catalog slugs", () => {
  assert.throws(() => validateProposalLines([pack, { ...pack, code: " a1 " }]), /repetidos/);
  const catalog = { ...pack, productSlug: "kit" };
  assert.throws(() => validateProposalLines([catalog, { ...catalog, code: "B2" }]), /repetidos/);
});

test("rejects external, protocol-relative and executable photos", () => {
  for (const image of [
    "https://example.org/kit.jpg", "//example.org/kit.jpg", "/\\example.org/kit.jpg",
    "javascript:void(0)", "data:image/svg+xml;base64,AAAA"
  ]) {
    assert.throws(() => validateProposalLines([{ ...pack, image }]), /Foto inválida/);
  }
});

test("matches reordered items but rejects altered totals, quantities and identities", () => {
  const summary = proposalSummary(validateProposalLines([pack, { ...pack, productSlug: "kit" }]));
  const [a, b] = summary.lines.map(({ slug, quantity }) => ({ slug, quantity }));
  const total = summary.subtotalCents;
  assert.ok(matchesProposal(summary, [b, a], total));
  assert.ok(!matchesProposal(summary, [a, b], total - 1));
  assert.ok(!matchesProposal(summary, [a, { ...b, quantity: 3 }], total));
  assert.ok(!matchesProposal(summary, [a, { ...b, slug: "other" }], total));
  assert.ok(!matchesProposal(summary, [a, a], total));
  assert.ok(!matchesProposal(summary, [a], total));
});

test("requires a 43-character URL-safe token", () => {
  const token = "a".repeat(41) + "-_";
  assert.ok(isProposalToken(token));
  assert.ok(!isProposalToken(token.slice(1)));
  assert.ok(!isProposalToken(token + "a"));
  assert.ok(!isProposalToken(token.replace("-", "/")));
});

test("only enabled, unused and unrevoked proposals before expiry are usable", () => {
  const row = { enabled: true, revokedAt: null, orderNumber: null, expiresAt: new Date(1000) };
  assert.ok(canUseProposal(row, 999));
  assert.ok(!canUseProposal(row, 1000));
  assert.ok(!canUseProposal({ ...row, enabled: false }, 999));
  assert.ok(!canUseProposal({ ...row, revokedAt: new Date(900) }, 999));
  assert.ok(!canUseProposal({ ...row, orderNumber: "test" }, 999));
});
