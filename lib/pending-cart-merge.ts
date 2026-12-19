import { validSlug, type Saved } from "./shopping-library";

// A guest's explicit selection, never an account draft or an applied cart.
// One unfinished confirmation per tab, tied to the identified customer and
// the exact cart the customer reviewed. Prices are checked again on submit.
const key = "rg:pending-cart-merge:v1";
let fallback: string | null | undefined;
let memoryOwner: string | undefined;
type PendingRow = Saved & { input?: string; excluded?: boolean };

export function pendingMergeSnapshot() {
  if (fallback !== undefined) return fallback;
  try { return sessionStorage.getItem(key); } catch { return null; }
}

function setPending(raw: string | null) {
  try {
    if (raw === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, raw);
    fallback = undefined;
  } catch {
    // A blocked session store must not interfere with the open review.
    fallback = raw;
  }
  window.dispatchEvent(new Event("rg:cart-reminder"));
}

export function matchesMergeOwner(scope: string, storedScope: string) {
  return scope === storedScope || (storedScope === "guest" && scope === memoryOwner);
}

export function holdMerge(scope: string, restoreCart: string, rows: PendingRow[], stored = true) {
  const raw = JSON.stringify({ scope, restoreCart, rows });
  memoryOwner = stored ? undefined : scope;
  if (stored) setPending(raw);
  else {
    // A customer known only to this page may never be restored on reload.
    try { sessionStorage.removeItem(key); } catch { /* blocked */ }
    fallback = raw;
    window.dispatchEvent(new Event("rg:cart-reminder"));
  }
  return raw;
}

export function clearMerge(expected: string | null = pendingMergeSnapshot()) {
  if (expected && expected === pendingMergeSnapshot()) {
    memoryOwner = undefined;
    setPending(null);
  }
}

export function pendingRows(raw: string | null, scope: string, cart: string): PendingRow[] | null {
  if (!raw || !scope.startsWith("customer:")) return null;
  try {
    const data = JSON.parse(raw);
    if (data.scope !== scope || data.restoreCart !== cart) return null;
    const rows: PendingRow[] = data.rows;
    if (!Array.isArray(rows) || !rows.length || !rows.every(row =>
      row && validSlug(row.slug) && typeof row.name === "string" && typeof row.code === "string" &&
      typeof row.id === "string" && !!row.id && (row.sku === null || typeof row.sku === "string") &&
      (row.input === undefined || typeof row.input === "string") &&
      (row.excluded === undefined || typeof row.excluded === "boolean") &&
      [row.packs, row.pieces, row.price].every(n => Number.isSafeInteger(n) && n > 0)
    ) || new Set(rows.map(row => row.slug)).size !== rows.length) return null;
    return rows;
  } catch { return null; }
}
