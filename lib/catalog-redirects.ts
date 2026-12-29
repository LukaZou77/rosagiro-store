// Only confirmed duplicates. The range page and both blue 120 ml offers stay separate.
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
  }
] as const;

export const retiredProductSlugs = retiredProductRoutes.map(({ from }) => from);

// Retain exact barcode discovery without relabelling the active product's SKU.
export function replacementForBarcode(query: string) {
  return retiredProductRoutes.find((entry) => "barcode" in entry && entry.barcode === query)?.to;
}
