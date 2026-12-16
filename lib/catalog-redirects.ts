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
  }
] as const;

// Retain exact barcode discovery without relabelling the active product's SKU.
export function replacementForBarcode(query: string) {
  return retiredProductRoutes.find((entry) => "barcode" in entry && entry.barcode === query)?.to;
}
