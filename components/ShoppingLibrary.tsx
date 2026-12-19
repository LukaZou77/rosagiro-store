"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Bell, BookmarkPlus, ClipboardList, Clock3, Copy, Ellipsis, Heart, ListPlus, Share2, ShoppingBag } from "lucide-react";
import { useShopScope } from "./ShopScope";
import { readCart, useLineQuantity } from "./CartCount";
import { clearMerge, matchesMergeOwner, pendingMergeSnapshot, pendingRows } from "@/lib/pending-cart-merge";
import { cartScope } from "./CartReminder";
import { emptyLibrary, remember, readyWatches, rearmWatches, type Product, type Watch, type CartItem } from "@/lib/shopping-library";
import { getQuotes, library, listen, markSelectionEntry, show, update, url, type Screen } from "@/lib/shopping-library-client";
import styles from "./ShoppingLibrary.module.css";

const empty = () => emptyLibrary;
function notice(message: string) {
  window.dispatchEvent(new CustomEvent("rg:library-feedback", { detail: message }));
}

export function ShoppingEntry({ selection, recent, inline }: { selection?: boolean; recent?: boolean; inline?: boolean }) {
  const router = useRouter();
  const scope = useShopScope();
  const value = useSyncExternalStore(listen, () => library(scope), empty);
  const label = recent ? "Vistos recentemente" : selection ? "Favoritos" : "Minhas compras";
  const Icon = recent ? Clock3 : selection ? Heart : ClipboardList;
  const count = selection ? value.favorites.length : 0;
  return <button type="button" className={["rg-shopping-entry", selection && "rg-selection-entry", styles.entry, inline && styles.inline].filter(Boolean).join(" ")}
    aria-label={label + (count ? " (" + count + ")" : "")} title={label} disabled={!scope}
    onClick={() => {
      if (!selection && !recent) return show({ kind: "tab", tab: "plans" });
      const target = recent ? "/minha-selecao?aba=recentes" : "/minha-selecao";
      if (location.pathname === "/minha-selecao") {
        window.scrollTo({ top: 0, behavior: "instant" });
        router.replace(target);
      } else {
        markSelectionEntry();
        router.push(target);
      }
    }}>
    <Icon size={19} aria-hidden /><span>{label}</span>{count ? <b>{count}</b> : null}
  </button>;
}

export function SavedCardCount({ slug, pieces }: { slug: string; pieces: number }) {
  const quantity = useLineQuantity(slug);
  return quantity > 0 && quantity % pieces === 0
    ? <span className="saved-card-count"><ShoppingBag aria-hidden size={15}/>{quantity / pieces} no carrinho</span>
    : null;
}

// All visible cards share one observer. Measuring the heading never changes its
// content or dimensions, including after a font load or viewport change.
let headingObserver: ResizeObserver | undefined;
function syncModelLabel(heading: Element) {
  const label = heading.closest(".product-card-body")?.querySelector("[data-product-reference]");
  label?.toggleAttribute("data-complete", heading.scrollHeight <= heading.clientHeight + 1 &&
    heading.scrollWidth <= heading.clientWidth + 1);
}

export function ShoppingTools({ detail, placement, selection, ...item }: Product & { detail?: boolean; placement?: "heading" | "body"; selection?: boolean }) {
  const { slug, name, code, available, family, consultation } = item;
  const heading = detail && placement === "heading";
  const body = detail && placement === "body";
  const tools = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (detail || typeof ResizeObserver === "undefined") return;
    const card = tools.current?.closest(".product-card");
    if (!card?.querySelector("[data-product-reference]")) return;
    const title = card.querySelector(".product-card-title h3");
    if (!title) return;
    headingObserver ??= new ResizeObserver(entries => {
      for (const entry of entries) syncModelLabel(entry.target);
    });
    headingObserver.observe(title);
    return () => headingObserver?.unobserve(title);
  }, [detail, slug, name]);
  const scope = useShopScope();
  const selected = useSyncExternalStore(listen, () => library(scope).favorites.some(row => row.slug === slug), () => false);
  const watching = useSyncExternalStore(listen, () => library(scope).watches.some(row => row.slug === slug), () => false);
  useEffect(() => {
    if (!detail || heading || !scope) return;
    const recent = library(scope).recent;
    if (recent[0]?.slug !== slug) update(scope, { recent: remember(recent, { slug, name, code }).slice(0, 60) });
  }, [detail, heading, scope, slug, name, code]);
  const favorite = selected ? "Remover dos favoritos" : "Adicionar aos favoritos";
  return <div ref={tools} className={heading ? styles.detail + " rg-tool-heading" : detail ? styles.detail : styles.tools}>
    {detail && !body && code && <button type="button" title="Copiar código" aria-label={"Copiar código " + code}
      onClick={async () => {
        try { await navigator.clipboard.writeText(code); notice("Código copiado."); }
        catch { show({ kind: "item", item }); }
      }}><Copy size={16} aria-hidden />{!heading && "Copiar código · "}{code}</button>}
    {!body && <button type="button" disabled={!scope} aria-pressed={selected} title={favorite} aria-label={favorite + " · " + name}
      onClick={() => {
        if (!scope) return;
        const rows = library(scope).favorites;
        update(scope, { favorites: selected ? rows.filter(row => row.slug !== slug) : remember(rows, { slug, name, code }) });
        const message = selected ? "Produto removido dos favoritos." : "Produto salvo nos favoritos.";
        if (!selected || !selection) notice(message);
        else window.dispatchEvent(new CustomEvent("rg:removed-favorite", { detail: { scope, slug, rows } }));
      }}><Heart size={18} fill={selected ? "currentColor" : "none"} aria-hidden />{detail && (selected ? "Favorito" : heading ? "Salvar" : "Favoritar")}</button>}
    {selection && available && !family && <button type="button" aria-label={"Salvar em lista · " + name} title="Salvar em lista"
      disabled={!scope} className="saved-card-list" onClick={() => show({ kind: "save", item })}><BookmarkPlus size={17} aria-hidden /></button>}
    {heading ? null : detail ? <>
      <button type="button" disabled={!scope} onClick={() => show({ kind: "save", item })}><ListPlus size={18} aria-hidden />Salvar em lista</button>
      <button type="button" disabled={!scope} onClick={() => show({ kind: "share", item })}><Share2 size={17} aria-hidden />Compartilhar</button>
      {(!available && !family || watching) && <button type="button" disabled={!scope} onClick={() => show({ kind: "watch", item })}>
        <Bell size={17} aria-hidden />{watching ? "Aviso ativo" : consultation ? "Avise-me quando puder comprar pelo site" : "Avise-me quando disponível"}</button>}
    </> : <button type="button" aria-label={"Mais opções · " + name} title="Salvar em lista ou compartilhar" disabled={!scope}
      onClick={() => show({ kind: "item", item })}><Ellipsis size={18} aria-hidden /></button>}
  </div>;
}

type Panel = typeof import("@/lib/shopping-library-panel").default;
export function ShoppingLibrary() {
  const scope = useShopScope();
  const [panel, setPanel] = useState<{ Component: Panel; scope: string; screen: Screen; opener: HTMLElement | null } | null>(null);
  const [message, setMessage] = useState("");
  const [ready, setReady] = useState<{ scope: string; items: Watch[] }>();
  const watches = useSyncExternalStore(listen, () => library(scope).watches, () => emptyLibrary.watches);
  const pending = useRef(0);
  const [checking, setChecking] = useState(false);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(n => n + 1), []);
  const close = useCallback(() => setPanel(null), []);
  useEffect(() => {
    if (!scope) return;
    function checkMerge() {
      const raw = pendingMergeSnapshot();
      if (raw && scope && (!matchesMergeOwner(scope, cartScope()) || !pendingRows(raw, scope, JSON.stringify(readCart())))) {
        clearMerge(raw);
      }
    }
    checkMerge();
    window.addEventListener("storage", checkMerge);
    window.addEventListener("pageshow", checkMerge);
    return () => {
      window.removeEventListener("storage", checkMerge);
      window.removeEventListener("pageshow", checkMerge);
    };
  }, [scope]);
  const open = useCallback(async (screen: Screen, owner: string, opener: HTMLElement | null) => {
    const id = ++pending.current;
    setMessage("Abrindo…");
    try {
      const { default: Component } = await import("@/lib/shopping-library-panel");
      if (pending.current === id) {
        setMessage("");
        if (screen.kind === "review" && screen.pendingMerge &&
            (screen.pendingMerge !== pendingMergeSnapshot() || !matchesMergeOwner(owner, cartScope()))) {
          setMessage("O carrinho mudou. Confira os itens antes de continuar.");
          return;
        }
        setPanel({ Component, scope: owner, screen, opener });
      }
    } catch {
      if (pending.current === id) setMessage("Confira a conexão e tente abrir novamente.");
    }
  }, []);
  useEffect(() => {
    if (!scope) return;
    const handle = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (event.type === "rg:library-feedback") { setMessage(detail); return; }
      const screen = event.type === "rg:review" ? {
        kind: "review", restoreCart: JSON.stringify(readCart()), name: detail.title,
        rows: detail.lines.map((line: CartItem & { packagePieces: number; packagePriceCents: number; name: string }) => ({
          slug: line.slug, name: line.name, code: "", id: "", sku: null, pieces: line.packagePieces,
          price: line.packagePriceCents, packs: line.quantity / line.packagePieces
        }))
      } : event.type === "rg:save-list" ? { kind: "cart", lines: detail.lines } : detail;
      open(screen, scope,
        document.activeElement instanceof HTMLElement ? document.activeElement : null);
    };
    const names = ["rg:library", "rg:save-list", "rg:library-feedback", "rg:review"];
    names.forEach(name => window.addEventListener(name, handle));
    return () => names.forEach(name => window.removeEventListener(name, handle));
  }, [scope, open]);

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(""), 3000);
    return () => window.clearTimeout(timer);
  }, [message]);

  useEffect(() => {
    if (!scope || !watches.length) return;
    let controller: AbortController | undefined;
    async function check() {
      if (!scope || document.hidden || controller) return;
      controller = new AbortController();
      const signal = controller.signal;
      setChecking(true);
      try {
        const quotes = await getQuotes(watches, signal);
        if (!signal.aborted && library(scope).watches === watches) {
          const next = rearmWatches(watches, quotes);
          if (next !== watches) update(scope, { watches: next });
          setReady({ scope, items: readyWatches(next, quotes) });
          setFailed(false);
        }
      } catch {
        if (!signal.aborted) { setReady(undefined); setFailed(true); }
      } finally {
        if (!signal.aborted) setChecking(false);
        controller = undefined;
      }
    }
    void check();
    const interval = window.setInterval(check, 180000);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("online", check);
    return () => {
      controller?.abort();
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("online", check);
    };
  }, [scope, watches, revision]);

  // Forget the old editor on profile changes, including a late dynamic import.
  // Login resumes explicitly through the new owner's callback.
  if (panel && panel.scope !== scope) setPanel(null);
  const active = scope && panel?.scope === scope ? panel : null;
  const items = ready && ready.scope === scope ? ready.items.filter(row => watches.includes(row)) : [];
  const alerts = items.filter(row => !row.dismissed);
  return <>
    <div className={styles.toast} role="status">{message}</div>
    {!active && scope && alerts.length > 0 && <div className={styles.alert} role="status">
      <a href={url(alerts[0])}><Bell size={17} aria-hidden />Já dá para comprar pelo site · {alerts[0].name}</a>
      <button type="button" onClick={() => show({ kind: "tab", tab: "watches" })}>Ver avisos ({alerts.length})</button>
      <button type="button" aria-label="Dispensar aviso" onClick={() => {
        const next = library(scope).watches.map(row => row === alerts[0] ? { ...row, dismissed: true } : row);
        if (!update(scope, { watches: next }, true)) {
          update(scope, { watches: next });
          setMessage("Aviso dispensado só nesta sessão. Verifique o armazenamento.");
        }
      }}>×</button>
    </div>}
    {active && <active.Component key={active.scope} scope={active.scope} initial={active.screen} opener={active.opener}
      ready={items} refresh={refresh} checking={checking} failed={failed} close={close}
      resume={(owner, screen) => open(screen, owner, active.opener)} />}
  </>;
}
