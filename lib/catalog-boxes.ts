import { INVENTORY_MANAGEMENT_ENABLED } from "./inventory-policy";
import { requiresCatalogConfirmation } from "./catalog-review";

type Sku = {
  id: string; code: string; name: string; active: boolean; image: string | null;
  priceCents: number | null;
};

type Source = {
  id: string; slug: string; name: string; active: boolean; skus: Sku[];
  priceCents: number; baseBoxPriceCents: number | null; baseBoxPieces: number | null;
  stockStatus: string; promotionEnabled?: boolean; promotionPackagePriceCents?: number | null;
  compareAtPriceCents?: number | null;
};

type Reference = { id: string; code: string; label: string; image: string; total: number | null; display?: string };
type Board = { id: string; price: number; pieces: number | null; description: string; packing: string; storeLot?: boolean; options: Reference[] };

// Verified supplier boards, 2026-12-16. Prices are whole-box cents, never rounded unit prices × 12.
// Owner-confirmed totals supersede conflicting printed terms for K026-4, LA3001-B and LB08-03-3.
// Keep matching the original SKU image before using the storefront presentation.
const boards: Record<string, Board> = {
  "lencos-demaquilantes-25-unidades-labranche": {
    id: "rgdrive_e970b4cca0b40de3d15cf536", price: 480, pieces: null, storeLot: true,
    description: "Lenços demaquilantes Labranche. Cada pacote contém 25 lenços. O lote de venda da RosaGiro reúne 12 pacotes de uma única referência. A caixa master contém 48 pacotes.",
    packing: "12 pacotes de 25 lenços",
    options: [
      { code: "LA3120", label: "Uva", total: 5760,
        id: "rgsku_68422173055189c984dd6531", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1_Xpnt5GcaSJh47TkyygB0X7q76fU0TAk/25054c011f38fb8d58a383c49573385b38fcfd912b0dc55e98023f4107b8fff8.jpg" },
      { code: "LA3121", label: "Morango", total: 5760,
        id: "rgsku_ef65b7fc581f6d5139ff0c8d", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1eykxsemZFvXSI0Qw2lQTGdBL8TjSCkUL/8484e8308877b1d0a76b5bba71cdef6a32eceaca08f43ea1a19121e1df6ae97b.jpg" },
      { code: "LA3122", label: "Melancia", total: 5760,
        id: "rgsku_354219c5f4abbd087338b134", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1rzL3WPhhMX7W1tqBYLMmN6ejqYI_BL5N/29b89e650b09e844bbc8e57daa569e681f373d589754790bf94218f1b6f97c5c.jpg" },
      { code: "LA3117", label: "Vitamina C", total: null,
        id: "rgsku_729ce829ddd68561e6183770", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1RCmyPe1W4j-oCgDhxuCDOVfPBZ3z13PD/57b29e9bee3ce51cfc18dd4a6bd414b2695799659ceb45d54073443b3c48a1fe.jpg" },
      { code: "LA3119", label: "Rosa Mosqueta", total: null,
        id: "rgsku_c3f5c06d4c001b85ae04c376", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1X3n9bsGPdUe4tgTYhr6bXNKmwp7OfSCp/df1e81ad57147cd50127c6ff4ee2091fc87e55b8fa89001486480f231ea2200b.jpg" }
    ]
  },
  "creme-facial-kakaziyan-k026": {
    id: "rgdrive_741114e3df62595351b19f71", price: 1200, pieces: null,
    description: "Creme facial Kakaziyan. As referências da linha K026 são identificadas pela cor da embalagem.",
    packing: "12 cremes",
    options: [
      { code: "K026-4", label: "Embalagem laranja", total: 14400, display: "/catalog/confirmed/k026-4.svg",
        id: "rgsku_55fc41d386b150ddf84881bb", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1KwwcI6gXLP3XEX0iVw5qrOC9iop_FIK-/7508b1afb3bae8aecf28dcb03e56d930bcabdca17381110df83ac411c3b88717.jpg" },
      { code: "K026-5", label: "Embalagem vermelha", total: 14400,
        id: "rgsku_957d9b75004b97c664bba1c9", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1yqmAaSElivOgtSTzww4V4sWm632HO5NZ/f7729aede38826667b2cc6afae10d7a43f3e1299c1db066b0bf2c1138060e872.jpg" },
      { code: "K026-6", label: "Embalagem rosa", total: 14400,
        id: "rgsku_45342449a5ab9232b8fa0361", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1dFpPYXTv5wX-Us5m-hbclF3VTNfzH414/5f3dbf54032a51c4349415d013f80138da01bf7a6e5f3fcee56d5303d249aa41.jpg" },
      { code: "K026-7", label: "Embalagem branca", total: 14400,
        id: "rgsku_b2e992e73e74508c0854642c", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1PnyBPZL0WjZiOnN_E_jSTy9NZuZUwMWB/1a1b3e1259a6d00c580d9ff5694264d13f42d383b9bddb87b737cc3f80903a3c.jpg" },
      { code: "K026-8", label: "Embalagem preta", total: 14400,
        id: "rgsku_fac59a01caa99e7a79eea9b7", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1W5VHHbF-t3TsOi2uSnuOluM-i3vxYHTt/8da11b38a9d3734600b9a9d1ae8d33530bf66099549707fdfc93b6ea4efb0313.jpg" },
      { code: "K026-9", label: "Embalagem marrom", total: 14400,
        id: "rgsku_a6b5b5b1d8a8bb08a9ebeaec", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1FHnjbGCSwEzltIfwU0C173QjLvQYp0Jm/d4f10308588e5b82629e907b6c648bb52cf51d8017808cb73c8799b31ac19f4a.jpg" }
    ]
  },
  "lapis-para-olhos-com-apontador-popflash-la3001": {
    id: "rgdrive_678c6dce81819132ddb0ea79", price: 120, pieces: 12,
    description: "Lápis para olhos Popflash com apontador na tampa. Confira a referência da caixa antes de comprar.",
    packing: "12 lápis",
    options: [
      { code: "LA3001-A", label: "Preto", total: 1440,
        id: "rgsku_9476a36cc30e0396b4f8469c", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1vNlt-8WGowHDB-H-cOmTO09HG2e997jz/258f6a38bb693f5c2135607ca5cef9e69e356375801b50e831cf7955356dd8ef.jpg" },
      { code: "LA3001-B", label: "Marrom", total: 1440, display: "/catalog/confirmed/la3001-b.svg",
        id: "rgsku_533eda482e871e4cf08ebfd3", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1dYRnacB6M2ED5s9q27QgkDfQylJIk3de/7d28889e88fb6a163fa06d9df58f4a3d1d2aa089669329724984150a9cd96edb.jpg" }
    ]
  },
  "lencos-demaquilantes-cocofleur-cf5022-25-lencos": {
    id: "rgdrive_c34f0e0c112b439005baad62", price: 899, pieces: 12,
    description: "Lenços demaquilantes CocoFleur. Cada pacote contém 25 lenços. O total da caixa com 12 pacotes varia conforme a fragrância. Para o pedido, vale o preço da caixa indicado em cada opção.",
    packing: "12 pacotes de 25 lenços",
    options: [
      { code: "CF5022", label: "Morango", total: 10790,
        id: "rgsku_1f52d2fe8c3ec9278585d1c8", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1KKVIdNj0XuZkLKcctJ7PJw5r3P1CfJ95/27a84289c2699818c34312ea1252e71836729363c04146af2af324a014cb111e.jpg" },
      { code: "CF5022-A", label: "Rosa", total: 10690,
        id: "rgsku_af9e2fee88e94584dec02d0f", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1eaS3Sy5KAAqkWIj1gmjiHOyu1TWpyrks/5309a2da94a7068743727dec263f783a51651cbffb264b98ec220430532322bf.jpg" },
      { code: "CF5022-B", label: "Coco", total: 10790,
        id: "rgsku_5dc3a6c8bbfe7b1c75329b58", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1zUqawxErU3X9-QLYu_AQZwhq175e2_64/56cdc8f968dee18ce30d52513fe0a8e4989fc20aa775adfdd03f90f93411740d.jpg" },
      { code: "CF5022-D", label: "Lavanda", total: 10690,
        id: "rgsku_99d432e8031f4864c7cb688f", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1y3brCkXNa7pA-ya-GVTn5bV7B_Vg-qQa/661a4051b912101e2f024400f322e21df5fd7b8a184106e24d4879872cdd56a1.jpg" }
    ]
  },
  "pinca-para-cilios-com-acabamento-colorido-la-bella": {
    id: "rgdrive_d1536239f35f3b041ae316f8", price: 400, pieces: null,
    description: "Pinças para cílios La Bella com acabamento multicolorido. Confira o formato da ponta na foto de cada referência.",
    packing: "12 pinças",
    options: [
      { code: "LB08-03-1", label: "Modelo 1", total: 4800,
        id: "rgsku_092e791c9790ab6c767d1866", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1PTdJx69TQ8Gn7o8rEK84FbhhisjD7kun/cddc21901696db0e84cbb6a5ff8c6309f59c79e4c96fae5a56fa9256d2957786.jpg" },
      { code: "LB08-03-2", label: "Modelo 2", total: 4800,
        id: "rgsku_d041d316d39343968a5349c6", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/12AYSf38tXkoN6DKBffZyuxLPShBzJQhp/b238bdde361828b3b39cdd2ae3fb5d925484b082da3856c3f3815d8ff38726f2.jpg" },
      { code: "LB08-03-3", label: "Modelo 3", total: 4800, display: "/catalog/confirmed/lb08-03-3.svg",
        id: "rgsku_53b3c8a803d3458e0823abec", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1jAKV9yn_d8SvuMamDo5c_4rmqp4EyCiQ/af8395ea9f63c20c00a4cf74153fa874f35c92b97d3c4c2fb518b4f2f9789d6c.jpg" },
      { code: "LB08-03-4", label: "Modelo 4", total: 4800,
        id: "rgsku_2a718a72a6bc986379c17c03", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1jp5wb0e4Gd_UWBJXGRWTfQehyr4v5Sko/ef0239cd7c601f874ef59a5089fcaf641d8a83a22c223c0707fd9d3fc52280b4.jpg" },
      { code: "LB08-03-5", label: "Modelo 5", total: 4800,
        id: "rgsku_7ce09b2476a8f573b9cc4ea8", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1ZX9mLRn4bUIXhkBY2dYR3B6QAYWmKBKQ/aac2dd4382f7d27402dde3eded68e691886248d1b92e6037440ff4491d0b7f20.jpg" }
    ]
  }
};

function boardFor(slug: string) {
  return Object.hasOwn(boards, slug) ? boards[slug] : undefined;
}

export function hasReferenceBoxes(slug: string) {
  return !!boardFor(slug);
}

// A fragment identifies a line within an existing product page. The parent slug stays canonical.
// Only known complete keys resolve. Never split a user-provided string and assume its suffix is valid.
const parentByKey = new Map(Object.entries(boards).flatMap(([slug, board]) =>
  board.options.map(r => [slug + "#ref-" + r.code.toLowerCase(), slug] as const)
));

export function boxParent(key: string) {
  return parentByKey.get(key) ?? key;
}

export function referenceBoxes(p: Source) {
  const board = boardFor(p.slug);
  if (!board || p.id !== board.id || !p.active || p.promotionEnabled ||
      p.promotionPackagePriceCents != null || p.compareAtPriceCents != null ||
      p.stockStatus !== "Sob consulta" || p.baseBoxPriceCents !== null ||
      p.baseBoxPieces !== board.pieces || p.priceCents !== board.price ||
      INVENTORY_MANAGEMENT_ENABLED || requiresCatalogConfirmation(p)) return null;

  const options = board.options.flatMap(r => {
    const sku = p.skus.find(s => s.id === r.id && s.code === r.code && s.active);
    if (!sku) return [];
    const id = "ref-" + r.code.toLowerCase();
    const total = sku.priceCents === board.price && sku.image === r.image ? r.total : null;
    return [{ id, key: p.slug + "#" + id, sku, label: r.label, image: r.display ?? r.image, total }];
  });
  const available = options.filter(r => r.total !== null);
  return { options, available, description: board.description, packing: board.packing, storeLot: !!board.storeLot };
}

export type ReferenceBoxes = NonNullable<ReturnType<typeof referenceBoxes>>;

// The browser supplies a key and quantity only. Both quote and order use this same resolver,
// rechecking the live parent and SKU, including price, image and promotion state.
export function resolveBox<T extends Source>(key: string, parent: T | undefined) {
  if (!parent) return null;
  if (key === parent.slug) return { product: parent, sku: null };
  if (parentByKey.get(key) !== parent.slug) return null;
  const option = referenceBoxes(parent)?.available.find(o => o.key === key);
  if (!option?.total) return null;
  const { sku, total, image, label } = option;
  return {
    sku,
    product: {
      ...parent,
      name: parent.name + " · " + sku.code + " (" + label + ")",
      image,
      baseBoxPieces: 12,
      baseBoxPriceCents: total
    }
  };
}
