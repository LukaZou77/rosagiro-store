"use client";

import Link from "next/link";
import { ShoppingBag } from "lucide-react";
import { readStore, saveStore } from "./ShopScope";
import { type MouseEvent, useMemo, useSyncExternalStore } from "react";
import { normalizeWholesaleLineQuantity } from "@/lib/wholesale-order";

const CART_KEY = "bela-viva-cart";
const QUICK_PURCHASE_OPEN_EVENT = "bela-viva-quick-purchase-open";

type CartLine = {
  slug: string;
  quantity: number;
};

export type { CartLine };

export function cartLineKey(line: Pick<CartLine, "slug">) {
  return line.slug;
}

export function sameCartLine(line: Pick<CartLine, "slug">, slug: string) {
  return line.slug === slug;
}

export function normalizeCartLines(input: unknown): CartLine[] {
  if (!Array.isArray(input)) return [];
  const byKey = new Map<string, CartLine>();

  for (const rawLine of input) {
    if (!rawLine || typeof rawLine !== 'object') continue;
    const candidate = rawLine as Partial<CartLine>;
    const slug = String(candidate.slug || "").trim();
    const quantity = normalizeWholesaleLineQuantity(candidate.quantity);
    if (!slug || quantity <= 0) continue;

    const key = cartLineKey({ slug });
    const existing = byKey.get(key);
    if (existing) existing.quantity = normalizeWholesaleLineQuantity(existing.quantity + quantity);
    else byKey.set(key, { slug, quantity });
  }

  return Array.from(byKey.values());
}

function subscribe(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener("bela-viva-cart-changed", callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener("bela-viva-cart-changed", callback);
  };
}

function getSnapshot() {
  return readStore(CART_KEY) || "[]";
}

function getServerSnapshot() {
  return "[]";
}

export function notifyCartChanged() {
  window.dispatchEvent(new Event("bela-viva-cart-changed"));
}

export function notifyQuickPurchaseOpen() {
  window.dispatchEvent(new Event(QUICK_PURCHASE_OPEN_EVENT));
}

export function readCart() {
  try {
    return normalizeCartLines(JSON.parse(getSnapshot()));
  } catch {
    return [];
  }
}

export function writeCart(cart: CartLine[]) {
  const lines = normalizeCartLines(cart);
  saveStore(CART_KEY, JSON.stringify(lines));
  if (!lines.length) {
    try {
      const id = JSON.parse(readStore("bela-viva-customer-session") || "null")?.customer?.id;
      saveStore("rg:draft:" + (id ? "customer:" + id : "guest"), null);
    } catch { /* Ignore invalid sessions. */ }
  }
  notifyCartChanged();
}

export function subscribeQuickPurchaseOpen(callback: () => void) {
  window.addEventListener(QUICK_PURCHASE_OPEN_EVENT, callback);
  return () => window.removeEventListener(QUICK_PURCHASE_OPEN_EVENT, callback);
}

// Freeze only the background while editing. The drawer uses the live snapshot.
let background: string | undefined;
const pieces = new Map<string, number>();
const refreshEvent = "rg:cart-display";
function backgroundSnapshot() { return background ?? getSnapshot(); }

export function recordPackages(lines: {slug:string;packagePieces?:number|null}[]) {
  let changed = false;
  for (const line of lines) {
    if (line.packagePieces && line.packagePieces > 0 && pieces.get(line.slug) !== line.packagePieces) {
      pieces.set(line.slug, line.packagePieces);
      changed = true;
    }
  }
  if (changed && background === undefined) window.dispatchEvent(new Event(refreshEvent));
}

function subscribeDisplay(refresh: () => void) {
  const update = () => { if (background === undefined) refresh(); };
  const off = subscribe(update);
  window.addEventListener(refreshEvent, update);
  return () => { off(); window.removeEventListener(refreshEvent, update); };
}

export function freezeCartDisplay(open: boolean) {
  background = open ? getSnapshot() : undefined;
  if (!open) window.dispatchEvent(new Event(refreshEvent));
}

function packageCount() {
  try {
    return normalizeCartLines(JSON.parse(backgroundSnapshot())).reduce((n, line) => {
      const size = pieces.get(line.slug);
      return n + (size ? Math.ceil(line.quantity / size) : 1);
    }, 0);
  } catch { return 0; }
}

export function useCartBadge() {
  return useSyncExternalStore(subscribeDisplay, packageCount, () => 0);
}

export function openQuickCart(event: MouseEvent<HTMLAnchorElement>) {
  if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.shiftKey || event.altKey || event.metaKey ||
    /^\/(carrinho|checkout)(\/|$)/.test(location.pathname) || !document.querySelector("dialog.quick-drawer-shell")) return;
  event.preventDefault();
  event.currentTarget.focus({ preventScroll: true });
  notifyQuickPurchaseOpen();
}

let lastSource: string | undefined;
let bySlug = new Map<string, number>();
function lineQuantity(slug: string) {
  const source = backgroundSnapshot();
  if (lastSource !== source) {
    try {
      bySlug = new Map(normalizeCartLines(JSON.parse(source)).map(line => [line.slug, line.quantity]));
    } catch { bySlug.clear(); }
    lastSource = source;
  }
  return bySlug.get(slug) ?? 0;
}
export function useLineQuantity(slug: string) {
  return useSyncExternalStore(subscribeDisplay, () => lineQuantity(slug), () => 0);
}

export function useCart(behindDrawer = false) {
  const snapshot = useSyncExternalStore(behindDrawer ? subscribeDisplay : subscribe, behindDrawer ? backgroundSnapshot : getSnapshot, getServerSnapshot);
  return useMemo(() => {
    try {
      return normalizeCartLines(JSON.parse(snapshot));
    } catch {
      return [];
    }
  }, [snapshot]);
}

export function CartCount() {
  const count = useCartBadge();
  return (
    <Link prefetch={false} onClick={openQuickCart} className="cart-link" href="/carrinho" aria-label="Abrir carrinho">
      <ShoppingBag size={17} aria-hidden="true" /><span className="cart-icon">Carrinho</span>
      <span className="cart-count">{count}</span>
    </Link>
  );
}
