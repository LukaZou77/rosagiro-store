import assert from "node:assert/strict";
import test from "node:test";
import { boxParent, choiceUnit, referenceBoxes, resolveBox } from "./catalog-boxes";
import { referenceQuantityUnit } from "./store-sales-lot";

const rose = {
  id: "rgdrive_dbacbe69063b456b06c3421f",
  name: "Ruby Rose Corretivo líquido So Real HB M604; grupos 1 e 2; C-BW10 a C-BW60",
  slug: "ruby-rose-corretivo-liquido-so-real-hb-m604-grupos-1-e-2-c-bw10-a-c-bw60",
  active: true,
  priceCents: 770,
  baseBoxPieces: 36,
  baseBoxPriceCents: 27720,
  wholesalePackage: "Caixa: 36 unidades; preço da embalagem R$ 277,20.",
  stockStatus: "Em estoque",
  descriptionPt: "",
  skus: [],
  image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/15AJwqn6p4Go7-McD25ierer5kH77b8aO/4936258df84a298f5154d7c0b3aff1d861ae65f30ccbf9844d2c16e6145e26c6.jpg"
};

const kit = {
  id: "cmqz9d3es00jzucuq57mstw0i",
  name: "Estojo de Maquiagem Amor Anjo AM-KT004",
  slug: "estojo-de-maquiagem-amor-anjo-am-kt004",
  active: true,
  priceCents: 4200,
  baseBoxPieces: 6,
  baseBoxPriceCents: 25200,
  wholesalePackage: "Caixa com 6 unidades: R$ 252,00.",
  stockStatus: "Em estoque",
  descriptionPt: "Este anúncio apresenta Estojo de Maquiagem Amor Anjo AM-KT004 como um kit pensado para manter produtos complementares reunidos em uma única embalagem. A apresentação reúne mais de uma função, cor ou item, conforme mostrado nas fotos. Os itens podem ser combinados ou usados separadamente conforme a composição mostrada nas fotos. Há 2 opções vinculadas ao produto, identificadas pelas fotos e pelos códigos de variação.",
  skus: [
    {
      id: "cmqz9d3fs00k2ucuqhniubxsb",
      name: "AM-KT004-01",
      active: true,
      priceCents: 4200,
      image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/estojo-de-maquiagem-amor-anjo-am-kt004/sku-01-am_kt004_01.jpg",
      code: "AM-KT004-01"
    },
    {
      id: "cmqz9d3g400k3ucuq1mcafxp4",
      name: "AM-KT004-04",
      active: true,
      priceCents: 4200,
      image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/estojo-de-maquiagem-amor-anjo-am-kt004/sku-02-am_kt004_04.jpg",
      code: "AM-KT004-04"
    }
  ],
  image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/estojo-de-maquiagem-amor-anjo-am-kt004/sku-01-am_kt004_01.jpg"
};

const serum = {
  id: "cmqz6lpq90066ssuqsiw9evvu",
  name: "Sérum Facial Melu By Ruby Rose RR-4000",
  slug: "serum-facial-melu-by-ruby-rose-rr-4000",
  active: true,
  priceCents: 940,
  baseBoxPieces: 5,
  baseBoxPriceCents: 4700,
  wholesalePackage: "Lote com 5 unidades da mesma opção: R$ 47,00.",
  stockStatus: "Em estoque",
  descriptionPt: "Sérum facial Melu by Ruby Rose em frasco com conta-gotas. Escolha entre Kiwi, Pêssego e Melancia. Cada lote contém 5 unidades da mesma versão.",
  skus: [
    {
      id: "cmqz6lprf0069ssuq1qxi0vvw",
      name: "RR-4000-1",
      active: true,
      priceCents: 940,
      image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/serum-facial-melu-by-ruby-rose-rr-4000/sku-01-rr_4000_1.jpg",
      code: "RR-4000-1"
    },
    {
      id: "cmqz6lpro006assuqf9m8gt1r",
      name: "RR-4000-2",
      active: true,
      priceCents: 940,
      image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/serum-facial-melu-by-ruby-rose-rr-4000/sku-02-rr_4000_2.jpg",
      code: "RR-4000-2"
    },
    {
      id: "cmqz6lprx006bssuq99cdzq9p",
      name: "RR-4000-3",
      active: true,
      priceCents: 940,
      image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/serum-facial-melu-by-ruby-rose-rr-4000/sku-03-rr_4000_3.jpg",
      code: "RR-4000-3"
    }
  ],
  image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/serum-facial-melu-by-ruby-rose-rr-4000/sku-01-rr_4000_1.jpg"
};

test("So Real requires one printed shade group and preserves the 36-piece parent terms", () => {
  const boxes = referenceBoxes(rose);
  assert.equal(boxes?.units, 36);
  assert.equal(choiceUnit(rose.slug), "caixa");
  assert.deepEqual(boxes?.available.map(option => option.label), [
    "G-1 · C-BW10, C-BW20 e C-BW30", "G-2 · C-BW40, C-BW50 e C-BW60"
  ]);
  for (const code of ["HB-M604G-1", "HB-M604G-2"]) {
    const key = rose.slug + "#ref-" + code.toLowerCase();
    assert.equal(boxParent(key), rose.slug);
    const line = resolveBox(key, rose);
    assert.equal(line?.sku?.code, code);
    assert.equal(line?.sku?.id, null);
    assert.equal(line?.product.baseBoxPieces, 36);
    assert.equal(line?.product.baseBoxPriceCents, 27720);
    assert.equal(line?.product.wholesalePackage, rose.wholesalePackage);
  }
  assert.equal(resolveBox(rose.slug + "#ref-hb-m604g-3", rose), null);
  assert.equal(resolveBox(rose.slug + "#ref-hb-m604g-1", { ...rose, skus: kit.skus }), null);
});

test("AM-KT004 keeps six kits of one color and RR-4000 keeps five bottles of one version", () => {
  assert.equal(choiceUnit(kit.slug), "caixa");
  assert.equal(choiceUnit(serum.slug), "lote");
  assert.deepEqual(referenceBoxes(kit)?.available.map(option => option.label), ["Rosa", "Azul"]);
  assert.deepEqual(referenceBoxes(serum)?.available.map(option => option.label), ["Kiwi", "Pêssego", "Melancia"]);
  for (const parent of [kit, serum]) {
    for (const sku of parent.skus) {
      const key = parent.slug + "#ref-" + sku.code.toLowerCase();
      assert.equal(boxParent(key), parent.slug);
      const line = resolveBox(key, parent);
      assert.equal(line?.sku?.id, sku.id);
      assert.equal(line?.product.image, sku.image);
      assert.equal(line?.product.baseBoxPieces, parent.baseBoxPieces);
      assert.equal(line?.product.baseBoxPriceCents, parent.baseBoxPriceCents);
      if (parent === serum) assert.equal(referenceQuantityUnit(key), "unidades");
    }
  }
  assert.equal(referenceQuantityUnit("gel#ref-eusou-gel-1"), "potes");
});

test("a changed parent or stale package blocks every option", () => {
  for (const parent of [rose, kit, serum]) {
    for (const change of [
      { id: "other" }, { name: "other" }, { image: "other" }, { active: false },
      { descriptionPt: "other" }, { wholesalePackage: "other" }, { stockStatus: "Sob consulta" },
      { priceCents: 1 }, { baseBoxPieces: 12 }, { baseBoxPriceCents: 1 },
      { promotionEnabled: true }, { promotionPackagePriceCents: 1 }, { compareAtPriceCents: 1 }
    ]) {
      assert.equal(referenceBoxes({ ...parent, ...change }), null);
    }
  }
});

test("mismatched real SKU evidence cannot resolve the affected option", () => {
  for (const parent of [kit, serum]) {
    const [first, ...rest] = parent.skus;
    const key = parent.slug + "#ref-" + first.code.toLowerCase();
    for (const change of [
      { id: "other" }, { name: "other" }, { code: "other" }, { active: false },
      { image: rest[0].image }, { priceCents: 1 }
    ]) {
      assert.equal(resolveBox(key, { ...parent, skus: [{ ...first, ...change }, ...rest] }), null);
    }
  }
});
