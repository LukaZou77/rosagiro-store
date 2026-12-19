import { emptyLibrary, parseLibrary, validSlug, type Item, type Library, type Product, type Quote, type Purchase, type CartItem, type Saved } from "./shopping-library";

export type Tab = "plans" | "orders" | "watches" | "favorites" | "recent";
export type Screen = { kind: "tab"; tab: Tab } | { kind: "item" | "watch" | "save"; item: Product } |
  { kind: "share"; item: Product; fromMenu?: boolean } |
  { kind: "cart"; lines: CartItem[] } | { kind: "review"; name: string; rows: Saved[]; order?: string; restoreCart?: string; pendingMerge?: string };

export function show(screen: Screen) {
  window.dispatchEvent(new CustomEvent("rg:library", { detail: screen }));
}

// history.length includes the forward stack. Opening a selection after
// going back replaces those entries, so prefer the actual referring entry.
export function markSelectionEntry() {
  try {
    sessionStorage.setItem("rg:selection-entry", String(history.length));
    sessionStorage.setItem("rg:selection-key", window.navigation?.currentEntry?.key ?? "");
    const prior = JSON.parse(sessionStorage.getItem("rg:from-results") || "null");
    if (prior?.href?.startsWith("/minha-selecao")) sessionStorage.removeItem("rg:from-results");
  } catch {}
}

export function canReturnFromSelection() {
  try {
    const key = sessionStorage.getItem("rg:selection-key");
    const nav = window.navigation;
    if (key && nav?.currentEntry) return nav.entries()[nav.currentEntry.index - 1]?.key === key;
    const depth = Number(sessionStorage.getItem("rg:selection-entry"));
    return depth > 0 && history.length === depth + 1;
  } catch { return false; }
}

const snapshots = new Map<string, Library>();
const temporary = new Set<string>();
const listeners = new Set<() => void>();
const key = (scope: string) => "rg:shopping:v1:" + scope;

export function localOnly(scope: string) {
  return temporary.has(scope);
}

export function library(scope: string | null) {
  if (!scope || typeof window === "undefined") return emptyLibrary;
  if (!snapshots.has(scope)) {
    try { snapshots.set(scope, parseLibrary(localStorage.getItem(key(scope)))); }
    catch { temporary.add(scope); snapshots.set(scope, emptyLibrary); }
  }
  return snapshots.get(scope)!;
}

function onStorage(event: StorageEvent) {
  for (const scope of snapshots.keys()) {
    if ((!event.key || event.key === key(scope)) && !temporary.has(scope)) snapshots.delete(scope);
  }
  listeners.forEach(listener => listener());
}

export function listen(listener: () => void) {
  if (!listeners.size) window.addEventListener("storage", onStorage);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) window.removeEventListener("storage", onStorage);
  };
}

export function update(scope: string, changes: Partial<Library>, persistent = false) {
  const next = { ...library(scope), ...changes };
  if (!temporary.has(scope)) {
    try { localStorage.setItem(key(scope), JSON.stringify(next)); }
    catch { temporary.add(scope); }
  }
  if (persistent && temporary.has(scope)) return false;
  snapshots.set(scope, next);
  listeners.forEach(listener => listener());
  return true;
}

export function url(item: Item) {
  return validSlug(item.slug) ? "/produto/" + item.slug : "/categoria/all";
}

export async function requestData<T>(body: object, signal: AbortSignal, endpoint = "/api/shopping-library"): Promise<T> {
  const ctrl = new AbortController();
  const abort = () => ctrl.abort();
  if (signal.aborted) abort();
  signal.addEventListener("abort", abort);
  const timer = window.setTimeout(abort, 15000);
  try {
    const response = await fetch(endpoint, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      cache: "no-store", signal: ctrl.signal
    });
    if (!response.ok) throw new Error("Falha na consulta.");
    return await response.json();
  } finally {
    window.clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
}

export async function getQuotes(items: { slug: string }[], signal: AbortSignal) {
  const slugs = [...new Set(items.map(item => item.slug).filter(validSlug))];
  const rows: Quote[] = [];
  for (let i = 0; i < slugs.length; i += 100) {
    const { products } = await requestData<{ products: Quote[] }>({ action: "products", slugs: slugs.slice(i, i + 100) }, signal);
    rows.push(...products);
  }
  return rows;
}

export async function getOrders(scope: string, signal: AbortSignal, orderNumber?: string) {
  if (!scope.startsWith("customer:")) return [];
  const started = Date.now();
  const { orders } = await requestData<{ orders: Purchase[] }>({
    action: "orders", customerId: scope.slice(9), orderNumber, summaryOnly: !orderNumber
  }, signal);
  // A relative lifetime avoids trusting that the device clock matches the server.
  return orders.map(order => ({ ...order, validUntil: started + order.accessRemainingMs }))
    .filter(order => order.validUntil > Date.now());
}
