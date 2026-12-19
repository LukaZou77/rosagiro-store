import type { CartLine } from "./CartCount";
import type { CartSummary } from "@/lib/cart-summary";
import { missingLines, parseDraft } from "@/lib/restore-shopping";
import { clearMerge } from "@/lib/pending-cart-merge";
import { readStore, saveStore } from "./ShopScope";

const ownerKey = "rg:cart-owner";
const reminderEvent = "rg:cart-reminder";

export function cartScope() {
  try {
    const customer = JSON.parse(readStore("bela-viva-customer-session") || "null")?.customer;
    return customer?.id && customer.name && customer.whatsappDigits && typeof customer.whatsapp === "string"
      ? "customer:" + customer.id : "guest";
  } catch { return "guest"; }
}

export function readReminder(scope: string) {
  return readStore("rg:draft:" + scope);
}

export function subscribeReminder(refresh: () => void) {
  window.addEventListener("storage", refresh);
  window.addEventListener("pageshow", refresh);
  window.addEventListener(reminderEvent, refresh);
  return () => {
    window.removeEventListener("storage", refresh);
    window.removeEventListener("pageshow", refresh);
    window.removeEventListener(reminderEvent, refresh);
  };
}

export function saveReminder(scope: string, value: string | null) {
  if (readReminder(scope) === value) return;
  saveStore("rg:draft:" + scope, value);
  window.dispatchEvent(new Event(reminderEvent));
}

// A pending snapshot has no prices and can never be passed to the merge flow.
export function pendingReminder(cart: CartLine[]) {
  return JSON.stringify({ pending: cart });
}

// The live cart is shared. Only a cart belonging to one profile may become
// that profile's reminder. Track individual owners only while profiles mix.
function editedOwner(scope: string, before: CartLine[], after: CartLine[]) {
  if (!after.length) return null;
  const previous = readStore(ownerKey);
  if (!previous || previous === scope || previous === "guest" || !before.length) return scope;
  const owners = new Map<string, string>();
  if (previous.startsWith("[")) {
    try {
      for (const [slug, owner] of JSON.parse(previous)) owners.set(slug, owner);
    } catch { /* Unknown ownership stays private until those rows are removed. */ }
  }
  const existing = new Map(before.map(row => [row.slug, row.quantity]));
  const next = after.map(({ slug, quantity }) => {
    const owner = owners.get(slug) ?? (previous.startsWith("[") ? "mixed" : previous);
    if (!existing.has(slug) || owner === "guest" || owner === scope) return [slug, scope];
    // A changed quantity on another profile's SKU cannot safely be attributed.
    return [slug, existing.get(slug) === quantity ? owner : "mixed"];
  });
  return next.every(([, owner]) => owner === next[0][1]) ? next[0][1] : JSON.stringify(next);
}

export function cartEdited(before: CartLine[], after: CartLine[]) {
  if (JSON.stringify(before) !== JSON.stringify(after)) clearMerge();
  const scope = cartScope();
  const owner = editedOwner(scope, before, after);
  saveStore(ownerKey, owner);
  if (owner && owner !== scope) return;
  const value = readReminder(scope);
  if (!value) return;
  const draft = parseDraft(value);
  // A draft with outstanding items belongs to a different purchase. Editing
  // or emptying today's cart must not delete those items, even on /carrinho.
  if (draft.length ? missingLines(draft, before).length : value !== pendingReminder(before)) return;
  saveReminder(scope, after.length ? pendingReminder(after) : null);
}

export function rememberCart(scope: string, cart: CartLine[], summary: CartSummary | null, leaving = false) {
  if (!cart.length || scope !== cartScope()) return;
  const owner = readStore(ownerKey);
  if (owner && owner !== scope) return;
  // Claim legacy carts on the first review, even if a different saved purchase
  // is waiting. A later account switch cannot claim them on pagehide.
  if (!owner) saveStore(ownerKey, scope);
  const value = readReminder(scope);
  const draft = parseDraft(value);
  if (draft.length && missingLines(draft, cart).length) return;
  if (!leaving && !draft.length && value !== pendingReminder(cart)) return;
  if (summary) {
    const rows = summary.lines.flatMap(line => line.available && line.packageValid && line.packagePieces && line.packagePriceCents
      ? [{ slug: line.slug, name: line.name, quantity: line.quantity, packagePieces: line.packagePieces, packagePriceCents: line.packagePriceCents }]
      : []);
    if (rows.length === cart.length && rows.every((row, i) => row.slug === cart[i].slug && row.quantity === cart[i].quantity)) {
      saveReminder(scope, JSON.stringify(rows));
      return;
    }
  }
  if (leaving && !draft.length) saveReminder(scope, pendingReminder(cart));
}
