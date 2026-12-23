"use client";

import { useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { Check, LoaderCircle, X } from "lucide-react";
import { money } from "@/lib/money";
import { continuousEnabled } from "@/lib/shop-preferences";
import { trackShoppingStage } from "@/lib/shopping-journey-client";
import { type Addition, acceptsAddition, additionTarget, lifetime, readAdditions } from "./CartAddition";
import { notifyQuickPurchaseOpen, readCart, writeCart } from "./CartCount";
import { cartScope } from "./CartReminder";
import { isTemporaryCartOwner } from "./CustomerSession";
import { reviewCart } from "./CartReview";
import { trackProductEvent } from "./ProductAnalyticsTracker";
import styles from "./PendingAdditions.module.css";

const transferKey = "rg:pending-packs:v1";
export const changedMessage = "O carrinho mudou. Confira a quantidade antes de continuar.";
type Entry = {
  add: Addition;
  state: "checking" | "success" | "failed";
  controller?: AbortController;
  origin?: HTMLElement;
  message?: string;
  retry?: boolean;
};
const empty: Entry[] = [];
let entries = empty;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function replace(slug: string, next?: Entry) {
  entries = entries.filter(e => e.add.slug !== slug);
  if (next) entries.push(next);
  persist();
  listeners.forEach(fn => fn());
}
function dismiss(entry: Entry) {
  if (entries.includes(entry)) replace(entry.add.slug);
}
export function checking(slug?: string) {
  return entries.some(e => e.state === "checking" && (!slug || e.add.slug === slug));
}
export function useChecking(slug?: string) {
  return useSyncExternalStore(subscribe, () => checking(slug), () => false);
}

function validOwner(a: Addition) {
  return a.owner === cartScope() || isTemporaryCartOwner(a.owner);
}
function unchanged(a: Addition) {
  const cart = readCart();
  return (!a.hadCart || cart.length > 0) && (cart.find(i => i.slug === a.slug)?.quantity ?? 0) === a.from;
}

// Ownership belongs to the cart, not the product card that happened to start
// the request. Multiple cards for one SKU share a single in-flight operation.
export async function addPack(add: Addition, origin?: HTMLElement, onAdded?: (drawer: boolean) => void) {
  const { slug, pieces, from, price, reference, owner } = add;
  if (checking(slug)) return;
  const controller = new AbortController();
  const entry: Entry = { add, state: "checking", controller, origin };
  replace(slug, entry);
  const fail = (message: string, retry = false) => {
    if (entries.includes(entry)) replace(slug, { add, state: "failed", message, retry });
  };
  const next = additionTarget(add);
  if (!next || !validOwner(add) || !unchanged(add)) return fail(changedMessage);
  const remaining = lifetime - (Date.now() - add.started);
  const timer = setTimeout(() => controller.abort(), Math.min(10000, remaining));
  try {
    const quote = await reviewCart([{ slug, quantity: next }], controller.signal);
    if (!entries.includes(entry)) return;
    if (controller.signal.aborted || Date.now() - add.started >= lifetime) throw Error();
    if (!validOwner(add) || !unchanged(add)) return fail(changedMessage);
    const line = quote.lines[0];
    if (!acceptsAddition(add, quote)) {
      fail(line.warning || quote.orderLimitNotice || "Embalagem alterada. Atualize a página.");
      if (from && line.packagePieces && from % line.packagePieces) notifyQuickPurchaseOpen();
      return;
    }
    if (price && line.packagePriceCents !== price && !window.confirm(
      line.name + "\nO preço por embalagem passou de " + money(price) + " para " + money(line.packagePriceCents!) + ". Confirmar o novo valor?"
    )) return dismiss(entry);

    // The buyer may have edited the cart in another tab during the quote or confirmation.
    const cart = readCart();
    const current = cart.find(row => row.slug === slug);
    if (!entries.includes(entry) || !validOwner(add) || (add.hadCart && !cart.length) ||
        (current?.quantity ?? 0) !== from) return fail(changedMessage);
    if (Date.now() - add.started >= lifetime) return fail("Confirme o preço novamente.", true);
    if (current) current.quantity = next;
    else cart.push({ slug, quantity: next });
    writeCart(cart);
    const done: Entry = { add, state: "success", origin };
    replace(slug, done);
    setTimeout(() => dismiss(done), 2300);
    const drawer = !continuousEnabled(owner);
    if (origin?.isConnected) onAdded?.(drawer);
    if (drawer) notifyQuickPurchaseOpen();
    try {
      trackShoppingStage("cart_add");
      trackProductEvent({ type: "ADD_TO_CART", slug: reference?.slug ?? slug,
        skuId: reference?.skuId ?? null, quantity: pieces, item: add.item });
    } catch { /* Telemetry is never a reason to repeat a purchase. */ }
  } catch (error) {
    // WebKit may reject a request on unload just before pagehide. Let the
    // navigation invalidate this realm before processing a network failure.
    if (error instanceof TypeError) await new Promise(resolve => setTimeout(resolve, 150));
    if (!entries.includes(entry)) return;
    if (validOwner(add) && unchanged(add)) fail("Não foi possível adicionar. Confira sua conexão.", true);
    else fail(changedMessage);
  } finally {
    clearTimeout(timer);
  }
}

// Persist before fetch. The next document can read sessionStorage before
// pagehide on the previous one. Never save an in-memory-only identity.
function persist() {
  const owner = cartScope();
  const pending = entries.filter(e => e.state === "checking" && e.add.owner === owner && !isTemporaryCartOwner(owner));
  try {
    if (pending.length) sessionStorage.setItem(transferKey, JSON.stringify(pending.map(e => e.add)));
    else sessionStorage.removeItem(transferKey);
  } catch { /* Keep working in memory if browser storage is disabled. */ }
}
function leave() {
  for (const e of entries) e.controller?.abort();
  entries = empty;
  listeners.forEach(fn => fn());
}
function restore() {
  try {
    const raw = sessionStorage.getItem(transferKey);
    if (!raw) return;
    for (const add of readAdditions(raw, cartScope(), Date.now())) {
      if (unchanged(add)) void addPack(add);
    }
    persist();
  } catch { /* Private browsing may disable storage. */ }
}
function invalidate(event: StorageEvent) {
  if (event.key !== null && event.key !== "bela-viva-customer-session") return;
  for (const entry of entries) {
    if (!validOwner(entry.add)) {
      entry.controller?.abort();
      dismiss(entry);
    }
  }
}

export function AdditionStatus({ drawer = false }: { drawer?: boolean }) {
  const list = useSyncExternalStore(subscribe, () => entries, () => empty);
  // Re-evaluate the location of the initiating button after client navigation.
  usePathname();
  useEffect(() => {
    if (drawer) return;
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", restore);
    window.addEventListener("storage", invalidate);
    restore();
    return () => {
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("storage", invalidate);
    };
  }, [drawer]);
  const visible = list.filter(e => e.state === "failed" || (drawer ? e.state === "checking" : !e.origin?.isConnected));
  if (!visible.length) return null;
  return <div className={drawer ? styles.inline : styles.stack}>
    {visible.map(e => {
      const { add, state } = e;
      const name = add.reference?.code || add.item?.name || add.slug;
      return <div key={add.slug} className={styles.notice} role={state === "failed" ? "alert" : "status"}>
        {state === "checking" ? <LoaderCircle aria-hidden size={18}/> : state === "success" ? <Check aria-hidden size={18}/> : null}
        <div><strong title={name}>{name}</strong>
          {e.message || (state === "checking" ? "Conferindo a embalagem…" : "Adicionado ao carrinho")}
          {e.retry && <button type="button" onClick={() => {
            if (entries.includes(e)) void addPack({ ...add, started: Date.now() });
          }}>Tentar novamente</button>}
        </div>
        {state === "failed" && <button type="button" aria-label="Fechar aviso" onClick={() => dismiss(e)}><X size={18}/></button>}
      </div>;
    })}
  </div>;
}
