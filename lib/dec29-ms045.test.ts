import assert from "node:assert/strict";
import test from "node:test";
import { boxParent, choiceUnit, referenceBoxes, resolveBox } from "./catalog-boxes";

const slug = "kit-de-maquiagem-amor-anjo-am-ms045";
const photos = "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/kit-de-maquiagem-amor-anjo-am-ms045/";
const product = {
  slug, id: "cmqz998tc00dvucuqbgqx5bk4", active: true, stockStatus: "Em estoque",
  name: "Kit de Maquiagem Amor Anjo AM-MS045",
  descriptionPt: "Este anúncio apresenta Kit de Maquiagem Amor Anjo AM-MS045 como um kit pensado para manter produtos complementares reunidos em uma única embalagem. A apresentação reúne mais de uma função, cor ou item, conforme mostrado nas fotos. Os itens podem ser combinados ou usados separadamente conforme a composição mostrada nas fotos. Há 2 opções vinculadas ao produto, identificadas pelas fotos e pelos códigos de variação.",
  image: photos + "sku-01-am_ms045_01.jpg",
  priceCents: 1690, baseBoxPieces: 12, baseBoxPriceCents: 20280,
  wholesalePackage: "Caixa com 12 unidades: R$ 202,80.",
  skus: [
    { id: "cmqz998uj00dyucuqypuirvtd", code: "AM-MS045-01", name: "AM-MS045-01",
      image: photos + "sku-01-am_ms045_01.jpg", active: true, priceCents: 1690 },
    { id: "cmqz998uu00dzucuqetu04fun", code: "AM-MS045-02", name: "AM-MS045-02",
      image: photos + "sku-02-am_ms045_02.jpg", active: true, priceCents: 1690 }
  ]
};

test("AM-MS045 offers both photographed colours in separate boxes of 12 kits", () => {
  const boxes = referenceBoxes(product);
  assert.equal(choiceUnit(slug), "caixa");
  assert.deepEqual(boxes?.available.map(option => option.label), ["Rosa claro", "Rosa intenso"]);
  assert.equal(boxes?.packing, "12 kits da mesma cor");
  for (const sku of product.skus) {
    const key = slug + "#ref-" + sku.code.toLowerCase();
    assert.equal(boxParent(key), slug);
    const line = resolveBox(key, product);
    assert.equal(line?.sku?.id, sku.id);
    assert.equal(line?.product.image, sku.image);
    assert.equal(line?.product.priceCents, 1690);
    assert.equal(line?.product.baseBoxPieces, 12);
    assert.equal(line?.product.baseBoxPriceCents, 20280);
  }
});

test("AM-MS045 rejects stale quotes, master cartons and mismatched SKU photos", () => {
  const key = slug + "#ref-am-ms045-02";
  for (const change of [
    { priceCents: 1840, baseBoxPriceCents: 22080 },
    { baseBoxPieces: 120 },
    { wholesalePackage: "Embalagem fechada com 12 unidades: R$ 220,80." },
    { promotionEnabled: true }
  ]) {
    assert.equal(resolveBox(key, { ...product, ...change }), null);
  }
  const [first, second] = product.skus;
  for (const change of [{ image: first.image }, { priceCents: 1840 }, { active: false }]) {
    const changed = { ...product, skus: [first, { ...second, ...change }] };
    assert.equal(resolveBox(key, changed), null);
    assert.equal(resolveBox(slug + "#ref-am-ms045-01", changed)?.sku?.id, first.id);
  }
});
