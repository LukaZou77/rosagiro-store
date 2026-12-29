import sameOptionLots from "./same-option-lots.json";
import { INVENTORY_MANAGEMENT_ENABLED } from "./inventory-policy";
import { requiresCatalogConfirmation } from "./catalog-review";

type Sku = {
  id: string; code: string; name: string; active: boolean; image: string | null;
  priceCents: number | null;
};

type Source = {
  id: string; slug: string; name: string; active: boolean; image?: string; skus: Sku[];
  wholesalePackage?: string | null; descriptionPt?: string;
  priceCents: number; baseBoxPriceCents: number | null; baseBoxPieces: number | null;
  stockStatus: string; promotionEnabled?: boolean; promotionPackagePriceCents?: number | null;
  compareAtPriceCents?: number | null;
};

type Reference = { id: string | null; code: string; label: string; image: string; total: number | null; display?: string };
type Board = {
  id: string; price: number; pieces: number | null; description: string; packing: string;
  storeLot?: boolean; lotText?: string; options: Reference[];
  parentTotal?: number; parentImage?: string; status?: string; printedGroups?: boolean; sameOptionTerms?: string;
  reviewedParent?: Pick<Source, "wholesalePackage" | "descriptionPt"> & { name?: string };
};

// Verified supplier boards, 2026-12-16. Prices are whole-box cents, never rounded unit prices × 12.
// Owner-confirmed totals supersede conflicting printed terms for K026-4, LA3001-B and LB08-03-3.
// Keep matching the original SKU image before using the storefront presentation.
const boards: Record<string, Board> = {
  // 2026-12-29. Preserve the printed groups and match individual options to their actual SKU photos.
  "ruby-rose-corretivo-liquido-so-real-hb-m604-grupos-1-e-2-c-bw10-a-c-bw60": {
    id: "rgdrive_dbacbe69063b456b06c3421f", price: 770, pieces: 36, parentTotal: 27720,
    status: "Em estoque", printedGroups: true,
    parentImage: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/15AJwqn6p4Go7-McD25ierer5kH77b8aO/4936258df84a298f5154d7c0b3aff1d861ae65f30ccbf9844d2c16e6145e26c6.jpg",
    reviewedParent: {
      name: "Ruby Rose Corretivo líquido So Real HB M604; grupos 1 e 2; C-BW10 a C-BW60",
      wholesalePackage: "Caixa: 36 unidades; preço da embalagem R$ 277,20.",
      descriptionPt: ""
    },
    packing: "36 corretivos do grupo escolhido",
    description: "Escolha o grupo de tons do corretivo líquido So Real Ruby Rose HB-M604. O grupo 1 reúne C-BW10, C-BW20 e C-BW30. O grupo 2 reúne C-BW40, C-BW50 e C-BW60.",
    options: [
      { code: "HB-M604G-1", label: "G-1 · C-BW10, C-BW20 e C-BW30", total: 27720,
        id: null, image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/15AJwqn6p4Go7-McD25ierer5kH77b8aO/4936258df84a298f5154d7c0b3aff1d861ae65f30ccbf9844d2c16e6145e26c6.jpg" },
      { code: "HB-M604G-2", label: "G-2 · C-BW40, C-BW50 e C-BW60", total: 27720,
        id: null, image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/15AJwqn6p4Go7-McD25ierer5kH77b8aO/4936258df84a298f5154d7c0b3aff1d861ae65f30ccbf9844d2c16e6145e26c6.jpg" }
    ]
  },
  "kit-de-maquiagem-amor-anjo-am-ms045": {
    id: "cmqz998tc00dvucuqbgqx5bk4", price: 1690, pieces: 12, parentTotal: 20280,
    status: "Em estoque",
    parentImage: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/kit-de-maquiagem-amor-anjo-am-ms045/sku-01-am_ms045_01.jpg",
    reviewedParent: {
      name: "Kit de Maquiagem Amor Anjo AM-MS045",
      wholesalePackage: "Caixa com 12 unidades: R$ 202,80.",
      descriptionPt: "Este anúncio apresenta Kit de Maquiagem Amor Anjo AM-MS045 como um kit pensado para manter produtos complementares reunidos em uma única embalagem. A apresentação reúne mais de uma função, cor ou item, conforme mostrado nas fotos. Os itens podem ser combinados ou usados separadamente conforme a composição mostrada nas fotos. Há 2 opções vinculadas ao produto, identificadas pelas fotos e pelos códigos de variação."
    },
    packing: "12 kits da mesma cor",
    description: "Escolha o estojo rosa claro ou rosa intenso do kit de maquiagem Amor Anjo AM-MS045. Cada caixa contém 12 kits da cor escolhida.",
    options: [
      { code: "AM-MS045-01", label: "Rosa claro", total: 20280,
        id: "cmqz998uj00dyucuqypuirvtd", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/kit-de-maquiagem-amor-anjo-am-ms045/sku-01-am_ms045_01.jpg" },
      { code: "AM-MS045-02", label: "Rosa intenso", total: 20280,
        id: "cmqz998uu00dzucuqetu04fun", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/kit-de-maquiagem-amor-anjo-am-ms045/sku-02-am_ms045_02.jpg" }
    ]
  },
  "estojo-de-maquiagem-amor-anjo-am-kt004": {
    id: "cmqz9d3es00jzucuq57mstw0i", price: 4200, pieces: 6, parentTotal: 25200,
    status: "Em estoque",
    parentImage: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/estojo-de-maquiagem-amor-anjo-am-kt004/sku-01-am_kt004_01.jpg",
    reviewedParent: {
      name: "Estojo de Maquiagem Amor Anjo AM-KT004",
      wholesalePackage: "Caixa com 6 unidades: R$ 252,00.",
      descriptionPt: "Este anúncio apresenta Estojo de Maquiagem Amor Anjo AM-KT004 como um kit pensado para manter produtos complementares reunidos em uma única embalagem. A apresentação reúne mais de uma função, cor ou item, conforme mostrado nas fotos. Os itens podem ser combinados ou usados separadamente conforme a composição mostrada nas fotos. Há 2 opções vinculadas ao produto, identificadas pelas fotos e pelos códigos de variação."
    },
    packing: "6 kits da mesma cor",
    description: "Escolha a cor do estojo de maquiagem Amor Anjo AM-KT004. Cada caixa contém 6 kits da cor escolhida.",
    options: [
      { code: "AM-KT004-01", label: "Rosa", total: 25200,
        id: "cmqz9d3fs00k2ucuqhniubxsb", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/estojo-de-maquiagem-amor-anjo-am-kt004/sku-01-am_kt004_01.jpg" },
      { code: "AM-KT004-04", label: "Azul", total: 25200,
        id: "cmqz9d3g400k3ucuq1mcafxp4", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/estojo-de-maquiagem-amor-anjo-am-kt004/sku-02-am_kt004_04.jpg" }
    ]
  },
  "serum-facial-melu-by-ruby-rose-rr-4000": {
    id: "cmqz6lpq90066ssuqsiw9evvu", price: 940, pieces: 5, parentTotal: 4700,
    status: "Em estoque", storeLot: true, sameOptionTerms: "Lote com 5 unidades da mesma opção: R$ 47,00.",
    parentImage: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/serum-facial-melu-by-ruby-rose-rr-4000/sku-01-rr_4000_1.jpg",
    reviewedParent: {
      name: "Sérum Facial Melu By Ruby Rose RR-4000",
      wholesalePackage: "Lote com 5 unidades da mesma opção: R$ 47,00.",
      descriptionPt: "Sérum facial Melu by Ruby Rose em frasco com conta-gotas. Escolha entre Kiwi, Pêssego e Melancia. Cada lote contém 5 unidades da mesma versão."
    },
    packing: "5 unidades da mesma opção",
    description: "Sérum facial Melu by Ruby Rose em frasco com conta-gotas. Escolha entre Kiwi, Pêssego e Melancia. Cada lote contém 5 unidades da mesma versão.",
    lotText: "Lote com 5 unidades da mesma opção: R$ 47,00.",
    options: [
      { code: "RR-4000-1", label: "Kiwi", total: 4700,
        id: "cmqz6lprf0069ssuq1qxi0vvw", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/serum-facial-melu-by-ruby-rose-rr-4000/sku-01-rr_4000_1.jpg" },
      { code: "RR-4000-2", label: "Pêssego", total: 4700,
        id: "cmqz6lpro006assuqf9m8gt1r", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/serum-facial-melu-by-ruby-rose-rr-4000/sku-02-rr_4000_2.jpg" },
      { code: "RR-4000-3", label: "Melancia", total: 4700,
        id: "cmqz6lprx006bssuq99cdzq9p", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/serum-facial-melu-by-ruby-rose-rr-4000/sku-03-rr_4000_3.jpg" }
    ]
  },
  // 2026-12-17. Bind existing priced products to their reviewed parent and individual packs.
  "duo-blush-e-iluminador-melu-rr-1002m": {
    id: "rgdrive_f4a3ea4d5dc732cc4e940527", price: 735, pieces: 12, parentTotal: 8820,
    status: "Sob consulta",
    parentImage: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1JPJfbMh23IJK2CVWVck_avlhhYZdq6eF/2eb95572fa6ab98995783933c50b917bdeda5fa182a69d29108413e4c47bb3cd.jpg",
    packing: "12 unidades da mesma cor",
    description: "Escolha a cor do duo de blush e iluminador Melu RR-1002M. As opções vão de 1 a 4. Cada caixa contém 12 unidades de uma única cor.",
    options: [
      { code: "RR-1002/1", label: "Cor 1", total: 8820,
        id: "rgsku_75078e69e0cbdca208d4b7a0", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1JPJfbMh23IJK2CVWVck_avlhhYZdq6eF/2eb95572fa6ab98995783933c50b917bdeda5fa182a69d29108413e4c47bb3cd.jpg" },
      { code: "RR-1002/2", label: "Cor 2", total: 8820,
        id: "rgsku_94a308d0b1aca3c3fb5f7721", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1JPJfbMh23IJK2CVWVck_avlhhYZdq6eF/2eb95572fa6ab98995783933c50b917bdeda5fa182a69d29108413e4c47bb3cd.jpg" },
      { code: "RR-1002/3", label: "Cor 3", total: 8820,
        id: "rgsku_77495d385385312e022f9555", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1JPJfbMh23IJK2CVWVck_avlhhYZdq6eF/2eb95572fa6ab98995783933c50b917bdeda5fa182a69d29108413e4c47bb3cd.jpg" },
      { code: "RR-1002/4", label: "Cor 4", total: 8820,
        id: "rgsku_b8ca8383e95aaa6069c1b474", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1JPJfbMh23IJK2CVWVck_avlhhYZdq6eF/2eb95572fa6ab98995783933c50b917bdeda5fa182a69d29108413e4c47bb3cd.jpg" },
    ]
  },
  "sarah-s-beauty-caneta-delineadora-s3239": {
    id: "rgdrive_49ab6901de229fd292de639b", price: 530, pieces: 48, parentTotal: 25440,
    status: "Sob consulta",
    parentImage: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1beBJdqZBCC4w4wrq8xRthxUgTIUg3qxx/8eaaa73bf29049b8ce2d173d648570ab707751d264c05a6e6ef0c20020eb3664.jpg",
    packing: "48 canetas da mesma cor",
    description: "A caneta delineadora da Sarah’s Beauty tem duas referências. S3239P é preta e S3239M é marrom. São 48 canetas da cor escolhida por caixa.",
    options: [
      { code: "S3239M", label: "Marrom", total: 25440,
        id: "rgsku_a26085d0095bdbe3cec9c6b8", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1beBJdqZBCC4w4wrq8xRthxUgTIUg3qxx/8eaaa73bf29049b8ce2d173d648570ab707751d264c05a6e6ef0c20020eb3664.jpg" },
      { code: "S3239P", label: "Preto", total: 25440,
        id: "rgsku_92fd5eff464cab714e4198b5", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1cunJqCbsYyKj5uQFIdIs-Nr8H2qOGTow/1a542d83b8ecd59e8132df30900c26037fe1d23140d08bdaa128ac14a8a4c317.jpg" },
    ]
  },
  "yoyo-maquiamor-mascara-de-cilios-yyc-0067": {
    id: "rgdrive_0d694e9df3fee71eab7a6e72", price: 550, pieces: 24, parentTotal: 13200,
    status: "Sob consulta",
    parentImage: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1XdOHny2SD_nNEeydZXURIgxGd6xhO7z1/c029581985a8e213858ae6abc7446cf4ecfabe11a7e10d43cffe3b06b5a45567.jpg",
    packing: "24 máscaras",
    description: "A referência YYC-0067-A vem em embalagem prateada, com 24 máscaras por caixa. Para a versão B com embalagens de cores variadas, consulte a equipe pelo WhatsApp.",
    options: [
      { code: "YYC-0067-A", label: "Embalagem prateada", total: 13200,
        id: "rgsku_ed1924d110d290dd7275650e", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1XdOHny2SD_nNEeydZXURIgxGd6xhO7z1/c029581985a8e213858ae6abc7446cf4ecfabe11a7e10d43cffe3b06b5a45567.jpg" },
      { code: "YYC-0067-B", label: "Embalagens de cores variadas", total: null,
        id: "rgsku_8b398d88d01d26183e415b83", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1-V8ubmxjma1NlMbG_8wwPKoWFkIiDHp1/9afcedb7db32169ed3785010ea0ee7161c6d36224dbfba76a302d070a1accada.jpg" },
    ]
  },
  "eusou-gel-fixador-para-cabelos-220g": {
    id: "rgdrive_7df07a29cde11bb5044530ae", price: 650, pieces: 5, parentTotal: 3250,
    status: "Sob consulta", storeLot: true,
    parentImage: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1APi9v05L9fXKXiOBkdwgrpvjtgKawUlc/ea202fc686117ff4da110b5304820f742883749e2ec68aaa1baa6a87ab37c4b9.jpg",
    packing: "5 potes de 220 g",
    description: "O gel fixador Eusou vem em potes de 220 g. Os números 1 e 2 têm efeito de brilho molhado. O 3 indica fixação forte e o 4, extra forte. A RosaGiro vende em lotes de 5 potes da opção escolhida.",
    lotText: "Lote de venda da RosaGiro com 5 potes de 220 g da mesma referência.",
    options: [
      { code: "EUSOU-GEL-1", label: "Nº 1 · Médio, brilho molhado", total: 3250,
        id: "rgsku_4d4baa4b0eeaeb24745ae0cd", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1WCybQehlzlAN3PJGb_7GHI54-jJK4BKS/0a0ad1099ca9d677d05d33492fb94a6eef1d0adbe7bf9e21394316fa33e0936c.jpg" },
      { code: "EUSOU-GEL-2", label: "Nº 2 · Forte, brilho molhado", total: 3250,
        id: "rgsku_6383d555c480831b1a83cb0c", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1qTXEG4a5AKuf3RiEE3eNSvf8emS_32Xc/06b0112c5c45447ad20582f3d97618a4e3a83954772a846ad850c791dace167c.jpg" },
      { code: "EUSOU-GEL-3", label: "Nº 3 · Forte", total: 3250,
        id: "rgsku_c359e13a77c0d8a3921fa6e8", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1NzPG94QiqOzLeXEUuwfF6H6bx_IVjzOc/797bbf3f8bb1c7d802e0c2ee2f8ad9139d3b5950d96ddf41d1e3c8812bac05db.jpg" },
      { code: "EUSOU-GEL-4", label: "Nº 4 · Extra forte", total: 3250,
        id: "rgsku_3978f1e896e85f1f94cddbdf", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1APi9v05L9fXKXiOBkdwgrpvjtgKawUlc/ea202fc686117ff4da110b5304820f742883749e2ec68aaa1baa6a87ab37c4b9.jpg" },
    ]
  },
  "protetor-solar-facial-fps-30-vitamina-e-matto-verde": {
    id: "rgdrive_65c469dc4a14c21e33b7b3b2", price: 550, pieces: 12, parentTotal: 6600,
    status: "Sob consulta",
    parentImage: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1MYJn7-GlXJGWu-AS8YLXaj3BU16cgo7T/a8a13fb771a78f5a486dff26dada453be6c7fa3989b3375312e4a49d4b52acc2.jpg",
    packing: "12 bisnagas de 50 g",
    description: "O protetor solar facial Matto Verde FPS 30 com vitamina E vem em bisnagas de 50 g. Escolha a embalagem laranja, a azul (Spell) ou a rosa (Rosa Mosqueta). Cada caixa reúne 12 bisnagas da mesma versão.",
    options: [
      { code: "MATTO-FPS30-AZUL", label: "Azul · Spell", total: 6600,
        id: "rgsku_bd7d3702243a9c12f7fbf475", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1guvyMF0S2jopxU8BVTr7EIapQRrka1zz/51981bd4cbb9061a2c57b2d0c9faf19c15e4576f58cc9e6de37a8540d47c1c2a.jpg" },
      { code: "MATTO-FPS30-LARANJA", label: "Laranja", total: 6600,
        id: "rgsku_7b5f444d688b9b9abab48b83", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1MYJn7-GlXJGWu-AS8YLXaj3BU16cgo7T/a8a13fb771a78f5a486dff26dada453be6c7fa3989b3375312e4a49d4b52acc2.jpg" },
      { code: "MATTO-FPS30-ROSA", label: "Rosa · Rosa Mosqueta", total: 6600,
        id: "rgsku_75cdd1197288c9200953f055", image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1AARbV-fH8kt9VxN4-YsFfp6dg57X_-2R/bcea14f413474228090d7e3692faa3142640e9e5db12c14ba9de6282aa1ea2ca.jpg" },
    ]
  },
  "batom-charm-lips-ruby-rose-hb-l6001": {
    id: "rgdrive_bdf53b6c11899141865cdcb5", price: 520, pieces: 72, parentTotal: 37440,
    status: "Em estoque", printedGroups: true,
    reviewedParent: {
      wholesalePackage: "Caixa com 72 unidades: R$ 374,40.",
      descriptionPt: "Batom Charm Lips Ruby Rose HB-L6001. Disponibilidade sob consulta."
    },
    parentImage: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1tjR8ODF_iUUaDfsVvtflHaG5w1kNbyEV/23ae0c3b38d74bb317c23fe579cedfcc0240c2b3244ab283047bd829ba10bd3b.jpg",
    packing: "72 batons",
    description: "Escolha o grupo de cores do batom Charm Lips Ruby Rose HB-L6001. O G1 vai de CL01 a CL12 e o G2, de CL13 a CL24. A caixa tem 72 batons do grupo selecionado.",
    options: [
      { code: "HB-L6001-G1", label: "Grupo 1 · CL01 a CL12", total: 37440,
        id: null, image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1tjR8ODF_iUUaDfsVvtflHaG5w1kNbyEV/23ae0c3b38d74bb317c23fe579cedfcc0240c2b3244ab283047bd829ba10bd3b.jpg" },
      { code: "HB-L6001-G2", label: "Grupo 2 · CL13 a CL24", total: 37440,
        id: null, image: "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/boards/1tjR8ODF_iUUaDfsVvtflHaG5w1kNbyEV/23ae0c3b38d74bb317c23fe579cedfcc0240c2b3244ab283047bd829ba10bd3b.jpg" },
    ]
  },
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

// Only reviewed options on the exact supplier board can generate an order line.
// RG5 identifiers are internal storefront keys. They are never manufacturer part numbers.
for (const [slug, lot] of Object.entries(sameOptionLots)) {
  boards[slug] = {
    id: lot.id, price: lot.price, pieces: lot.pieces, parentTotal: lot.parentTotal,
    parentImage: lot.parentImage, status: "Em estoque", storeLot: true,
    sameOptionTerms: lot.wholesale, packing: "5 unidades da mesma opção",
    lotText: lot.wholesale, description: lot.description,
    options: lot.choices.map(({ label, code }) => ({
      id: null, code, label, total: lot.parentTotal, image: lot.parentImage
    }))
  };
}

function boardFor(slug: string) {
  return Object.hasOwn(boards, slug) ? boards[slug] : undefined;
}

// Only the priced, individually reviewed families use the new reselection and lot notices.
export function choiceUnit(slug: string) {
  const board = boardFor(slug);
  if (!board?.parentTotal) return undefined;
  return board.storeLot ? "lote" : "caixa";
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
      p.stockStatus !== (board.status ?? "Sob consulta") || p.baseBoxPriceCents !== (board.parentTotal ?? null) ||
      (board.parentImage !== undefined && board.parentImage !== p.image) ||
      (board.reviewedParent && ((board.reviewedParent.name && p.name !== board.reviewedParent.name) ||
        p.wholesalePackage !== board.reviewedParent.wholesalePackage ||
        p.descriptionPt !== board.reviewedParent.descriptionPt)) ||
      ((board.reviewedParent || board.sameOptionTerms) &&
        p.skus.length !== board.options.filter(r => r.id !== null).length) ||
      (board.sameOptionTerms && (p.wholesalePackage !== board.sameOptionTerms ||
        p.descriptionPt !== board.description || board.pieces !== 5 || board.parentTotal !== 5 * board.price)) ||
      p.baseBoxPieces !== board.pieces || p.priceCents !== board.price ||
      INVENTORY_MANAGEMENT_ENABLED || requiresCatalogConfirmation(p)) return null;

  const options = board.options.flatMap(r => {
    // These verified group boards have no individual ProductSku records.
    // Keep the exact group code/name on the order and leave the optional foreign key null.
    const sku = (board.printedGroups || board.sameOptionTerms) && r.id === null && r.image === p.image
      ? { id: null, code: r.code, name: r.label, image: r.image, active: true, priceCents: p.priceCents }
      : p.skus.find(s => s.id === r.id && s.code === r.code && s.active &&
        (!board.reviewedParent || s.name === r.code));
    if (!sku) return [];
    const id = "ref-" + r.code.toLowerCase();
    const total = sku.priceCents === board.price && sku.image === r.image ? r.total : null;
    return [{ id, key: p.slug + "#" + id, sku, label: r.label, image: r.display ?? r.image, total }];
  });
  const available = options.filter(r => r.total !== null);
  return {
    options, available, sameOption: !!board.sameOptionTerms, description: board.description, packing: board.packing,
    units: board.pieces ?? 12, storeLot: !!board.storeLot, lotText: board.lotText
  };
}

export type ReferenceBoxes = NonNullable<ReturnType<typeof referenceBoxes>>;

// The browser supplies a key and quantity only. Both quote and order use this same resolver,
// rechecking the live parent and SKU, including price, image and promotion state.
export function resolveBox<T extends Source>(key: string, parent: T | undefined) {
  if (!parent) return null;
  if (key === parent.slug) return { product: parent, sku: null };
  if (parentByKey.get(key) !== parent.slug) return null;
  const boxes = referenceBoxes(parent);
  const option = boxes?.available.find(o => o.key === key);
  if (!boxes || !option?.total) return null;
  const { sku, total, image, label } = option;
  return {
    sku,
    product: {
      ...parent,
      name: parent.name + " · " + sku.code + " (" + label + ")",
      image,
      baseBoxPieces: boxes.units,
      baseBoxPriceCents: total
    }
  };
}
