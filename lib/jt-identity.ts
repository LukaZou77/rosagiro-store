import { referenceBoxes } from "./catalog-boxes";

// Use the parent as read from the store, before resolveBox replaces its display name
// and package. Some selectable groups are virtual and have no ProductSku row.
export type JtIdentityProduct = Parameters<typeof referenceBoxes>[0] & {
  mpn: string | null;
  volume: string;
  weightGrams: number | null;
  wholesalePackage: string | null;
};

export type JtIdentity = Pick<JtIdentityProduct,
  "id" | "name" | "mpn" | "volume" | "weightGrams" | "baseBoxPieces" | "wholesalePackage"
> & {
  variants: [code: string, pieces: number][];
  allSkus: [id: string, code: string, name: string, active: boolean][];
};

// Never use the locale-dependent order from Prisma, or mutate the cart's SKU list.
function byKey([a]: [string, ...unknown[]], [b]: [string, ...unknown[]]) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function identityOf(product: JtIdentityProduct): JtIdentity {
  const { id, name, mpn, volume, weightGrams, baseBoxPieces, wholesalePackage } = product;
  const boxes = referenceBoxes(product);
  const variants = boxes ? boxes.available.map<JtIdentity["variants"][number]>(
    ({ sku }) => [sku.code, boxes.units]
  ).sort(byKey) : [];
  const allSkus = product.skus.map<JtIdentity["allSkus"][number]>(
    (sku) => [sku.id, sku.code, sku.name, sku.active]
  ).sort(byKey);
  return { id, name, mpn, volume, weightGrams, baseBoxPieces, wholesalePackage, variants, allSkus };
}
