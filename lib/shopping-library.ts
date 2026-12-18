import { MAX_WHOLESALE_LINE_QUANTITY, MAX_WHOLESALE_ORDER_TOTAL_CENTS } from "./wholesale-order";

export type Item = { slug: string; name: string; code: string };
export type Product = Item & {
  available: boolean;
  consultation?: boolean;
  family?: boolean;
  references?: { key: string; code: string; label: string; sku: string | null }[];
};
export type Quote = {
  slug: string;
  id: string;
  sku: string | null;
  name: string;
  pieces: number;
  price: number;
  limit: number;
  reason: string;
  requiresReference?: boolean;
  photo?: string;
  brand?: string;
  code?: string;
};
export type Saved = Item & {
  packs: number;
  price: number;
  pieces: number;
  id: string;
  sku: string | null;
};
// A search result is only a candidate. Never save a stale price or silently
// substitute another reference between the search and the user's click.
export function pickProduct(candidate: Quote, fresh?: Quote): Saved | null {
  if (!fresh || !validSlug(candidate.slug) || fresh.requiresReference ||
      !sameProduct(candidate, fresh) ||
      fresh.reason || fresh.price <= 0 || fresh.pieces <= 0 || fresh.limit < fresh.pieces ||
      candidate.price !== fresh.price || candidate.pieces !== fresh.pieces || candidate.reason) return null;
  const { slug, name, id, sku, price, pieces, code } = fresh;
  return { slug, name, id, sku, price, pieces, code: code || "", packs: 1 };
}

export type Plan = { key: string; name: string; rows: Saved[] };
export type Purchase = Plan & { date: string; cents: number; accessRemainingMs: number };
export type Watch = Item & { id: string; sku: string | null; dismissed?: boolean };
export type Library = { favorites: Item[]; recent: Item[]; watches: Watch[]; plans: Plan[] };
export type CartItem = { slug: string; quantity: number };
export const emptyLibrary: Library = { favorites: [], recent: [], watches: [], plans: [] };

export function validSlug(slug: unknown): slug is string {
  return typeof slug === "string" && slug.length <= 512 &&
    /^[\p{L}\p{N}_-]+(?:#ref-[\p{L}\p{N}._/-]+)?$/u.test(slug);
}

function validItem(item: Item) {
  return !!item && validSlug(item.slug) && typeof item.code === "string" && typeof item.name === "string";
}

function unique<T extends Item>(items: T[]) {
  return Array.isArray(items) && items.every(validItem) && new Set(items.map(item => item.slug)).size === items.length;
}

export function parseLibrary(raw: string | null) {
  if (!raw) return emptyLibrary;
  const data: Library = JSON.parse(raw);
  if (!data || !unique(data.favorites) || !unique(data.recent) || !unique(data.watches) ||
    !data.watches.every(watch => !!watch.id && typeof watch.id === "string") ||
    !Array.isArray(data.plans) ||
    !data.plans.every(plan => plan && typeof plan.name === "string" && typeof plan.key === "string" &&
      unique(plan.rows) && plan.rows.every(row => Number.isSafeInteger(row.packs) && row.packs > 0 &&
        Number.isSafeInteger(row.price) && Number.isSafeInteger(row.pieces) && typeof row.id === "string"))) {
    throw new Error("Dados inválidos.");
  }
  return data;
}

export function remember<T extends Item>(items: T[], item: T) {
  return [item, ...items.filter(other => other.slug !== item.slug)];
}

export function mergeRows(current: Saved[], additions: Saved[]) {
  return [...new Map([...current, ...additions].map(row => [row.slug, row])).values()];
}

export function validPacks(text: string, pieces: number) {
  return /^\d+$/.test(text) && Number(text) > 0 && Number(text) <= Math.floor(MAX_WHOLESALE_LINE_QUANTITY / Math.max(1, pieces));
}

export function sameProduct(original: Pick<Watch, "slug" | "id" | "sku">, live?: Quote) {
  return !!live && !!original.id && original.id === live.id && original.sku === live.sku && original.slug === live.slug;
}

export function readyWatches(watches: Watch[], quotes: Quote[]) {
  return watches.filter(row => quotes.some(q => sameProduct(row, q) && !q.requiresReference && !q.reason && q.price > 0 && q.pieces > 0 && q.limit >= q.pieces));
}

export function watchCandidate(row: Watch, live?: Quote): Watch | null {
  if (!live || !sameProduct(row, live) || !validSlug(row.slug) || live.requiresReference || !live.reason ||
      (row.slug.includes("#ref-") && !row.sku)) return null;
  const { slug, id, sku, name, code } = row;
  return { slug, id, sku, name, code };
}

// A missing or replaced reference is not evidence of a new availability cycle.
export function rearmWatches(watches: Watch[], quotes: Quote[]) {
  let changed = false;
  const next = watches.map(row => {
    if (!row.dismissed) return row;
    const waiting = watchCandidate(row, quotes.find(q => q.slug === row.slug));
    if (!waiting) return row;
    changed = true;
    return waiting;
  });
  return changed ? next : watches;
}

export function assess(row: Saved, live: Quote | undefined, existing: number, raw: string) {
  const pieces = live?.pieces || 0;
  const price = live?.price || 0;
  const valid = validPacks(raw, pieces);
  const cents = valid ? Number(raw) * price : 0;
  const quantity = valid ? Number(raw) * pieces : 0;
  const limit = pieces && live ? Math.floor((live.limit - existing) / pieces) : 0;
  const reason = !live || !sameProduct(row, live) ? "Referência indisponível. Confira o produto no catálogo."
    : live.reason || (!price || !pieces ? "Consulte a disponibilidade."
    : existing % pieces ? "Ajuste a quantidade no carrinho antes de adicionar."
    : limit < 1 ? "Limite atingido no carrinho."
    : "");
  const error = !valid ? "Informe um número inteiro de embalagens maior que zero."
    : Number(raw) > limit ? "Você pode adicionar até " + limit + " embalagem(ns)."
    : cents > MAX_WHOLESALE_ORDER_TOTAL_CENTS ? "O valor excede o limite do pedido." : "";
  const changed = !reason && (row.price !== price || row.pieces !== pieces);
  return { price, pieces, changed, reason, error, limit, quantity, cents };
}

export function combineCart(cart: CartItem[], additions: CartItem[]) {
  const next = new Map(cart.map(item => [item.slug, item.quantity]));
  for (const { slug, quantity } of additions) {
    const total = (next.get(slug) || 0) + quantity;
    if (!validSlug(slug) || !Number.isSafeInteger(total) || quantity <= 0 || total > MAX_WHOLESALE_LINE_QUANTITY) {
      throw new Error("Quantidade fora do limite.");
    }
    next.set(slug, total);
  }
  return Array.from(next, ([slug, quantity]) => ({ slug, quantity }));
}
