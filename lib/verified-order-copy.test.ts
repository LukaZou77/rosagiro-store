import test from "node:test";
import assert from "node:assert/strict";
import type { CatalogProduct } from "./catalog";
import { verifiedOrderCopy } from "./verified-order-copy";
import data from "./verified-order-copy.json";

test("supplier notice corrections are restricted to the reviewed orderable packages", () => {
  for (const [slug, v] of Object.entries(data)) {
    const p = { slug, active: true, name: v.name, brand: { name: "" }, image: v.image, mpn: v.mpn,
      stockStatus: v.stock, baseBoxPriceCents: v.total, baseBoxPieces: v.qty, descriptionPt: v.before,
      skus: [] } as unknown as CatalogProduct;
    assert.equal(verifiedOrderCopy(p, v.before, true), v.pt);
    assert.ok(v.before.endsWith(" Disponibilidade sob consulta."));
    assert.ok(!v.pt.includes("sob consulta"));
    assert.equal(verifiedOrderCopy(p, v.before, false), v.before);
    for (const edit of [{ slug: slug+"-v2" }, { mpn: "new" }, { name: "new" }, { image: "changed" },
      { active: false }, { promotionEnabled: true }, { stockStatus: "changed" }, { baseBoxPriceCents: v.total+1 },
      { baseBoxPieces: v.qty+1 }, { descriptionPt: "new" }, { skus: [{code:"NEW", active:true}] }]) {
      assert.equal(verifiedOrderCopy({ ...p, ...edit } as CatalogProduct, v.before, true), v.before);
    }
    assert.equal(verifiedOrderCopy(p, "new", true), "new");
  }
});
