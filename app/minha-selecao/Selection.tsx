"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight, ChevronLeft, Clock3, Heart, Trash2, X } from "lucide-react";
import { useShopScope } from "@/components/ShopScope";
import { emptyLibrary, type Item } from "@/lib/shopping-library";
import { library, listen, localOnly, update } from "@/lib/shopping-library-client";
import s from "./selection.module.css";

type Tab = "favorites" | "recent";
type Loader = { loadCardsAction: (slugs: string[]) => Promise<ReactNode[]> };
type Change = { tab: Tab; before: Item[]; removed: Item[]; message: string };
const server = () => emptyLibrary;
const batch = 24;

export function Selection({ tab, loadCardsAction }: { tab: Tab } & Loader) {
  const scope = useShopScope();
  const [transfer, setTransfer] = useState<{ owner: string; tab: Tab; rows: Item[] } | null>(null);
  useEffect(() => {
    if (scope !== "guest") return;
    function identified(event: Event) {
      const rows = library("guest")[tab];
      if (rows.length) setTransfer({ owner: (event as CustomEvent<string>).detail, tab, rows });
    }
    window.addEventListener("rg:identified", identified);
    return () => window.removeEventListener("rg:identified", identified);
  }, [scope, tab]);
  return <section id="savedPage" aria-labelledby="savedTitle" className={s.page}>
    <div className={s.back}><Back /></div>
    <div className={s.heading}>
      <h1 id="savedTitle">Minha seleção</h1>
      <Link href="/categoria/all" prefetch={false}>Ver catálogo <ArrowRight size={17} aria-hidden /></Link>
    </div>
    {transfer && scope === transfer.owner && tab === transfer.tab && <div className={s.transfer} role="status">
      <span>{tab === "favorites" ? "Trazer os favoritos desta visita para o seu perfil?" : "Trazer o histórico desta visita para o seu perfil?"}</span>
      <button type="button" onClick={() => {
        const current = library(scope)[tab];
        const keys = new Set(current.map(row => row.slug));
        const merged = [...transfer.rows.filter(item => !keys.has(item.slug)), ...current];
        update(scope, { [tab]: tab === "recent" ? merged.slice(0, 60) : merged });
        setTransfer(null);
      }}>Trazer {transfer.rows.length === 1 ? "produto" : "produtos"}</button>
      <button type="button" onClick={() => setTransfer(null)}>Agora não</button>
    </div>}
    {scope ? <LibraryView key={scope} scope={scope} tab={tab} loadCardsAction={loadCardsAction}/> : <div role="status" className={s.status}>Carregando…</div>}
  </section>;
}

function Back() {
  const router = useRouter();
  return <button type="button" onClick={() => {
    try {
      const depth = Number(sessionStorage.getItem("rg:selection-entry"));
      if (depth > 0 && history.length === depth + 1) return router.back();
    } catch {}
    router.replace("/categoria/all");
  }}><ChevronLeft size={17} aria-hidden/>Voltar</button>;
}

function LibraryView({ scope, tab, loadCardsAction }: { scope: string; tab: Tab } & Loader) {
  const data = useSyncExternalStore(listen, () => library(scope), server);
  const recent = tab === "recent";
  const items = data[tab];
  const [change, setChange] = useState<Change | null>(null);
  const notify = useCallback((action: Change) => setChange(action), []);
  useEffect(() => {
    const removed = (event: Event) => {
      const detail = (event as CustomEvent<{ scope: string; slug: string; rows: Item[] }>).detail;
      if (scope === detail.scope) notify({ tab: "favorites", before: detail.rows,
        removed: detail.rows.filter(item => item.slug === detail.slug), message: "Produto removido dos favoritos." });
    };
    window.addEventListener("rg:removed-favorite", removed);
    return () => window.removeEventListener("rg:removed-favorite", removed);
  }, [scope, notify]);
  useEffect(() => {
    if (!change) return;
    const timer = window.setTimeout(() => setChange(null), 5500);
    return () => clearTimeout(timer);
  }, [change]);
  function forget(item?: Item) {
    const before = library(scope).recent;
    update(scope, { recent: item ? before.filter(row => row.slug !== item.slug) : [] });
    notify({ tab: "recent", before, removed: item ? [item] : before,
      message: item ? "Produto removido do histórico." : "Histórico de produtos removido." });
  }
  function undo(action: Change) {
    // Restore only what this click removed, preserving intervening edits.
    const current = [...library(scope)[action.tab]];
    for (const item of action.removed) {
      if (!current.some(row => row.slug === item.slug)) {
        current.splice(Math.min(action.before.indexOf(item), current.length), 0, item);
      }
    }
    update(scope, { [action.tab]: action.tab === "recent" ? current.slice(0, 60) : current });
    setChange(null);
  }
  const Icon = recent ? Clock3 : Heart;
  return <>
    <nav className={s.tabs} aria-label="Minha seleção">
      <Link href="/minha-selecao" replace scroll={false} aria-current={!recent ? "page" : undefined}>
        <Heart size={19} aria-hidden/>Favoritos <span>{data.favorites.length}</span>
      </Link>
      <Link href="/minha-selecao?aba=recentes" replace scroll={false} aria-current={recent ? "page" : undefined}>
        <Clock3 size={19} aria-hidden/>Vistos recentemente <span>{data.recent.length}</span>
      </Link>
    </nav>
    <div className={s.meta}>
      <span>{localOnly(scope) ? "Disponível só nesta sessão." : "Salvo neste navegador."}</span>
      {recent && !!items.length && <button type="button" onClick={() => forget()}><Trash2 size={16} aria-hidden/>Limpar histórico</button>}
    </div>
    {items.length ? <Grid key={tab} scope={scope} items={items} tab={tab} forget={forget} loadCardsAction={loadCardsAction}/> :
      <div className={s.blank}>
        <Icon aria-hidden size={30} strokeWidth={1.5}/>
        <h2>{recent ? "Nenhum produto visto ainda" : "Seus favoritos ficam aqui"}</h2>
        <p>{recent ? "Abra um produto para encontrá-lo aqui na próxima visita." : "Toque no coração de um produto para guardar e comparar depois."}</p>
        <Link className="button primary" href="/categoria/all" prefetch={false}>Explorar catálogo <ArrowRight size={18} aria-hidden/></Link>
      </div>}
    {change && <div className={s.toast} role="status">
      <span>{change.message}</span>
      <button type="button" onClick={() => undo(change)}>Desfazer</button>
      <button type="button" aria-label="Fechar aviso" onClick={() => setChange(null)}><X size={16}/></button>
    </div>}
  </>;
}

function Grid({ scope, items, tab, forget, loadCardsAction }: { scope: string; items: Item[]; tab: Tab; forget: (item: Item) => void } & Loader) {
  const [limit, setLimit] = useState(batch);
  const [loaded, setLoaded] = useState(() => new Map<string, ReactNode>());
  const [failed, setFailed] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  const visible = items.slice(0, limit);
  const pending = JSON.stringify(visible.filter(item => !loaded.has(item.slug)).map(item => item.slug).slice(0, batch));
  useEffect(() => {
    const keys: string[] = JSON.parse(pending);
    if (!keys.length || failed) return;
    let live = true;
    loadCardsAction(keys).then(cards => {
      if (live) setLoaded(old => {
        const next = new Map(old);
        keys.forEach((key, i) => next.set(key, cards[i]));
        return next;
      });
    }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [pending, failed, loadCardsAction]);
  const grow = useCallback(() => setLimit(n => n + batch), []);
  const hasMore = items.length > limit;
  useEffect(() => {
    if (!hasMore || !more.current || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(entries => {
      if (entries[0]?.isIntersecting) grow();
    }, { rootMargin: "250px" });
    observer.observe(more.current);
    return () => observer.disconnect();
  }, [hasMore, grow]);
  return <>
    {failed && <div className={s.status} role="alert">Não foi possível carregar os produtos.
      <button type="button" onClick={() => setFailed(false)}>Tentar novamente</button></div>}
    <div id="savedGrid" className={"product-grid " + s.grid} aria-busy={pending !== "[]" && !failed}>
      {visible.map(item => <div className={s.tile} key={item.slug}>
        {!loaded.has(item.slug) ? <div className={s.placeholder} aria-hidden/> :
          loaded.get(item.slug) ?? <div className={s.missing}>
            <b>{item.name}</b><span>Produto indisponível.</span>
            {tab === "favorites" && <button type="button" onClick={() => {
              const rows = library(scope).favorites;
              update(scope, { favorites: rows.filter(row => row.slug !== item.slug) });
              window.dispatchEvent(new CustomEvent("rg:removed-favorite", { detail: { scope, slug: item.slug, rows } }));
            }}>Remover dos favoritos</button>}
          </div>}
        {tab === "recent" && <button type="button" className={s.remove} aria-label={"Remover do histórico · " + item.name}
          onClick={() => forget(item)}><X size={14} aria-hidden/>Remover do histórico</button>}
      </div>)}
    </div>
    {hasMore && <button className={s.more} type="button" ref={more} onClick={grow}>Ver mais produtos</button>}
  </>;
}
