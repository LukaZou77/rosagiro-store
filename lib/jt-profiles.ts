import "server-only";
import { isJtCheckoutEnabled, isJtCloudCheckoutEnabled, isJtReleaseCheckoutEnabled, usesLocalBridge } from "./jt-lab-mode";
import pinned from "./jt-pinned.generated.json";
let keys: Set<string> | undefined;
function packagedKeys() {
  if (!keys) {
    if (createHash("sha256").update(JSON.stringify(pinned)).digest("hex") !==
        "de2f24340a63955b9cef77f949b9589594a80dd02b9613ef5841b1b61e927baa") throw Error("Invalid freight snapshot");
    keys = new Set(pinned);
  }
  return keys;
}
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { boxParent, resolveBox } from "./catalog-boxes";
import { identityOf, type JtIdentityProduct } from "./jt-identity";
import { productWholesalePackagePieces } from "./product-wholesale";
import type { CartSummary } from "./cart-summary";

// This adapter is only used by the isolated checkout. The frozen identities are
// server-side and never become a response field, a client-provided input or a price.
const expected = "e3b5681bd7c780b4daf39575fbeefb8785a965ae09f66184b516ba5d89630ad1";
let originals: Map<string, string> | undefined;
let labels: Map<string,string> | undefined;
const packagedCatalog = () => isJtReleaseCheckoutEnabled() || usesLocalBridge() || isJtCloudCheckoutEnabled();
export const expandedCatalog = () => packagedCatalog() || process.env.RG_FREIGHT_PORT === "49653" ||
  process.env.RG_JT_ESTIMATES_LOCAL === "253";
function subcategories() {
  if (!labels) {
    const path = process.env.RG_JT_SUBCATEGORIES;
    if (!path) throw Error("Missing subcategory map");
    const bytes = readFileSync(path);
    if (createHash("sha256").update(bytes).digest("hex") !==
        "4f8b96dc3cf4752c2f24cc1f076a6c30e5dbc57a7d0044686b8b93a0e229e03d") throw Error("Unverified categories");
    labels = new Map(Object.entries(JSON.parse(bytes.toString("utf8"))));
  }
  return labels;
}
function baseline() {
  if (!originals) {
    const path = process.env.RG_JT_IDENTITIES;
    if (!path) throw Error("Missing physical identity map");
    const bytes = readFileSync(path);
    if (createHash("sha256").update(bytes).digest("hex") !== expected) throw Error("Unverified identity map");
    const rows = Object.entries(JSON.parse(bytes.toString("utf8")));
    if (rows.length !== 5301) throw Error("Incomplete identity map");
    originals = new Map(rows.map(([key, value]) => [key, JSON.stringify(value)]));
  }
  return originals;
}

export type Profiles = Record<string, {
  version: string; name: string; volume: string; subcategory?: string; grams: number | null; pieces: number;
}>;
// undefined = original 251 transport. null = missing data, do not use a frozen fallback.
export const liveCatalog = () => isJtCheckoutEnabled() && (process.env.RG_JT_CATALOG_LOCAL === "1" ||
  process.env.RG_FREIGHT_PORT === "49652" || expandedCatalog());
export function profilesFor(items: readonly {slug:string}[], parents: ReadonlyMap<string,JtIdentityProduct & { subcategory?: string }>) {
  if (!liveCatalog()) return undefined;
  try {
    const packed = packagedCatalog() ? packagedKeys() : null;
    const originals = packed ? null : baseline();
    const expanded = expandedCatalog();
    const tags = !packed && expanded ? subcategories() : null;
    const profiles: Profiles = Object.create(null);
    for (const {slug} of items) {
      const key = boxParent(slug);
      const parent = parents.get(key);
      if (!parent) return null;
      const identity = JSON.stringify(identityOf(parent));
      const resolved = resolveBox(slug, parent);
      if (!resolved) return null;
      const pieces = productWholesalePackagePieces(resolved.product);
      if (!pieces) return null;
      if (expanded && (typeof parent.subcategory !== "string" || parent.subcategory.length > 120)) return null;
      const matches = packed
        ? packed.has(createHash("sha256").update(JSON.stringify([key,identity,parent.subcategory])).digest("hex"))
        : originals?.get(key) === identity && (!tags || tags.get(key) === parent.subcategory);
      if (matches && (resolved.sku || parent.baseBoxPieces === pieces)) continue;
      const name = resolved.product.name.trim();
      if (!name || name.length > 256 || parent.volume.length > (expanded ? 256 : 96)) return null;
      const revision = expanded ? JSON.stringify([identity, parent.subcategory]) : identity;
      profiles[slug] = { version:createHash("sha256").update(revision).digest("hex"),
        ...(expanded ? {subcategory:parent.subcategory} : {}),
        name, volume:parent.volume, grams:parent.weightGrams, pieces };
    }
    return profiles;
  } catch { return null; }
}

const metadata = Symbol.for("rg.lab.shipping.profiles");
export function rememberProfiles(cart: CartSummary, parents: ReadonlyMap<string,JtIdentityProduct & { subcategory?: string }>) {
  if (liveCatalog() && cart.packageReady) {
    Object.defineProperty(cart, metadata, { value: profilesFor(cart.lines, parents) });
  }
}
export function readProfiles(cart: CartSummary): Profiles | null | undefined {
  if (!liveCatalog()) return undefined;
  return (cart as CartSummary & { [metadata]?: Profiles | null })[metadata] ?? null;
}

export function transport(profiles: Profiles | null | undefined) {
  if (!liveCatalog()) return {};
  if (!profiles) return null;
  return Object.keys(profiles).length ? { profiles } : {};
}
