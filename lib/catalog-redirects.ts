// Exact duplicates only. Retain distinct packaging and formula revisions.
export const retiredProductRoutes = [
  {
    from: "agua-micelar-dermachem-acido-salicilico-7908346903548",
    to: "agua-micelar-acido-salicilico-dermachem-250ml",
    barcode: "7908346903548"
  },
  {
    from: "ardell-cola-para-cilios-individuais-lashtite-dark-adhesive-9cd94ee6",
    to: "ardell-cola-escura-para-cilios-individuais-lashtite-234716"
  },
  {
    from: "sabonete-liquido-lovely-pitaya-rosa-mosqueta-face-beautiful-fb478-u",
    to: "sabonete-liquido-lovely-pitaya-rosa-mosqueta-face-beautiful-fb478"
  },
  {
    from: "amor-anjo-estojo-de-maquiagem-7-em-1-am-kt004-rosa",
    to: "estojo-de-maquiagem-amor-anjo-am-kt004"
  },
  {
    from: "disquinhos-fofinhos-de-algodao-dalla-makeup-g315551374",
    to: "disquinhos-fofinhos-de-algodao-dalla-makeup-dl0836"
  },
  {
    from: "dermachem-sabonete-facial-de-rosa-mosqueta-para-pele-sensivel-e-extrasseca-666e9981",
    to: "gel-argila-rosa-mosqueta-7908346900660"
  },
  {
    from: "body-splash-desodorante-colonia-you-mist-you-luluca-by-melu-rr-r5300",
    to: "melu-body-splash-luluca-wild-cherry-rr-b5300-2"
  },
  {
    from: "corretivo-liquido-blow-so-real-ruby-rose-hb-m604",
    to: "ruby-rose-corretivo-liquido-so-real-hb-m604-grupos-1-e-2-c-bw10-a-c-bw60"
  },
  {
    from: "corretivo-liquido-blow-so-real-ruby-rose-hb-m604g",
    to: "ruby-rose-corretivo-liquido-so-real-hb-m604-grupos-1-e-2-c-bw10-a-c-bw60"
  },
  {
    from: "meu-diario-de-maquiagem-gato-safibook-7898451960324",
    to: "safira-safi-book-meu-diario-de-maquiagem-capa-gatinha-60324"
  },
  {
    from: "serum-facial-safira-7898451967699",
    to: "safira-serum-facial-3-em-1-67699"
  },
  {
    from: "amor-anjo-estojo-de-maquiagem-7-em-1-am-kt004-azul",
    to: "estojo-de-maquiagem-amor-anjo-am-kt004"
  },
  {
    from: "gel-esfoliante-facial-acido-salicilico-dermachem-100g",
    to: "gel-esfoliante-dermachem-enzimatico-pele-oleosa-7908346900707"
  },
  {
    from: "sabonete-liquido-facial-acido-salicilico-dermachem",
    to: "sabonete-liquido-facial-dermachem-acido-salicilico-7908346900684"
  }
] as const;

export const retiredProductSlugs = retiredProductRoutes.map(({ from }) => from);

// Retain exact barcode discovery without relabelling the active product's SKU.
export function replacementForBarcode(query: string) {
  return retiredProductRoutes.find((entry) => "barcode" in entry && entry.barcode === query)?.to;
}
