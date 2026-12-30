"use client";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { IntentLink } from "./IntentLink";
import { useRouter } from "next/navigation";
import { ArrowRight, Clock3, Search, X } from "lucide-react";
import { useShopScope, readStore, saveStore } from "./ShopScope";
import { useHomeRecent } from "./HomeRecent";
import { OptimizedProductImage } from "./OptimizedProductImage";
import type { SearchAnswer } from "@/lib/store-search";
import styles from "./StoreSearch.module.css";

const defaultTerms = ["Batom", "Rímel", "Ruby Rose", "HB-S3000"];
const historyChange = "rg:search-history";

function listenHistory(refresh: () => void) {
  window.addEventListener(historyChange, refresh);
  window.addEventListener("storage", refresh);
  return () => {
    window.removeEventListener(historyChange, refresh);
    window.removeEventListener("storage", refresh);
  };
}

function historyTerms(raw: string | null): string[] {
  try {
    const list: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(list) ? [...new Set(list.filter(
      (item): item is string => typeof item === "string" && !!item.trim() && item.length <= 120
    ))].slice(0, 6) : [];
  } catch { return []; }
}

type Option = {
  text: string;
  href: string;
  kind: "history" | "recent" | "default" | "suggestion" | "product" | "results";
  item?: SearchAnswer["products"][number];
};

const optionKey = (option: Option) => option.kind + option.href;
const results=(term:string)=>"/categoria/all?q=" + encodeURIComponent(term);
// Only scroll the menu. scrollIntoView can move the page and hide the input
// behind the sticky header or change the keyboard viewport mid-selection.
function revealSelection(menu: HTMLElement) {
  const selected = menu.querySelector<HTMLElement>('[aria-selected="true"]');
  if (!selected) return;
  const bounds = menu.getBoundingClientRect();
  const item = selected.getBoundingClientRect();
  if (item.bottom > bounds.bottom - 1) menu.scrollTop += Math.ceil(item.bottom - bounds.bottom + 1);
  else if (item.top < bounds.top + 1) menu.scrollTop -= Math.ceil(bounds.top + 1 - item.top);
}

const bottomBars = 'nav.mobile-tabs, [data-detail], .quick-purchase-fab, aside[aria-label="Preferências de medição"]';

function positionMenu(form: HTMLFormElement, menu: HTMLElement) {
  const bounds = form.getBoundingClientRect();
  const view = window.visualViewport;
  const origin = view?.offsetTop ?? 0;
  const style = getComputedStyle(menu);
  const top = Math.max(origin + parseFloat(style.getPropertyValue("--safe-top")),
    document.querySelector(".topbar")?.getBoundingClientRect().bottom ?? 0);
  let bottom = origin + (view?.height ?? innerHeight) - parseFloat(style.getPropertyValue("--safe-bottom"));
  // Fixed bars can be below the keyboard, or visible and taller with a cart.
  for (const bar of document.querySelectorAll(bottomBars)) {
    const rect = bar.getBoundingClientRect();
    if (rect.height && rect.right > bounds.left && rect.left < bounds.right && rect.bottom > top) {
      bottom = Math.min(bottom, rect.top);
    }
  }
  const above = bounds.top - top;
  const below = bottom - bounds.bottom;
  const up = below < 170 && above > below;
  // When the keyboard pans past the form, clamp the anchoring edge as well.
  const anchor = up ? Math.min(bounds.top, bottom) : Math.max(bounds.bottom, top);
  const space = (up ? anchor - top : bottom - anchor) - 14;
  const offset = up ? bounds.bottom - anchor : anchor - bounds.top;
  menu.dataset.above = String(up);
  menu.style.setProperty("--space", Math.max(0, Math.floor(space)) + "px");
  menu.style.setProperty("--offset", (offset + 6) + "px");
  revealSelection(menu);
}

export function StoreSearch() {
  const scope=useShopScope();
  const router=useRouter();
  const recent=useHomeRecent();
  const key="rg:search:"+scope;
  const storedHistory=useSyncExternalStore(listenHistory,()=>scope ? readStore(key) : null,()=>null);
  const [query, change]=useState("");
  const [open, show]=useState(false);
  const [active, mark]=useState<string>();
  const [version, refresh]=useState(0);
  const [response, update]=useState<{term:string; answer?:SearchAnswer; failed?:boolean}>();
  const [composing, setComposing]=useState(false);
  const input=useRef<HTMLInputElement>(null);
  useEffect(()=>{
    const viewport=matchMedia("(max-width: 680px)");
    const sync=()=>{ if(input.current)input.current.placeholder=viewport.matches?"Produto ou código":"Buscar sérum, batom, perfume, pincel..."; };
    sync();
    viewport.addEventListener("change",sync);
    return ()=>viewport.removeEventListener("change",sync);
  },[]);
  const panel=useRef<HTMLDivElement>(null);
  const term=query.trim();
  const empty = open && !term;
  const history = empty ? historyTerms(storedHistory) : [];
  const visited = empty ? recent.products.slice(0, 2) : [];
  const defaults = empty && !history.length && !visited.length && !recent.loading ? defaultTerms : [];
  const lookup = !composing && open && term.length>1;
  const current=response?.term===term ? response : undefined;
  const answer=current?.answer;
  const visible = !composing && (lookup || empty);
  const options: Option[]=[
    ...history.map((text): Option => ({text,href:results(text),kind:"history"})),
    ...visited.map(({ suggestion: item }): Option => ({text:item.name,href:"/produto/"+item.slug,kind:"recent",item})),
    ...defaults.map((text): Option => ({text,href:results(text),kind:"default"})),
    ...(lookup&&answer?.correction?[{text:answer.correction,href:results(answer.correction),kind:"suggestion" as const}]:[]),
    ...(lookup ? answer?.products ?? [] : []).map((item): Option => ({text:item.name,href:"/produto/"+item.slug,kind:"product",item})),
    ...(lookup?[{text:term,href:results(term),kind:"results" as const}]:[])
  ];
  const focus=options.findIndex(option=>optionKey(option)===active);
  function saveHistory(terms: string[]) {
    saveStore(key, terms.length ? JSON.stringify(terms) : null);
    window.dispatchEvent(new Event(historyChange));
  }
  function remember(value:string) {
    const clean=value.trim().slice(0,120);
    if(scope && clean) saveHistory([clean,...historyTerms(readStore(key)).filter(x=>x!==clean)].slice(0,6));
  }
  function forget(value?: string) {
    if (!scope) return;
    input.current?.focus({ preventScroll: true });
    mark(undefined);
    saveHistory(value === undefined ? [] : historyTerms(readStore(key)).filter(term => term !== value));
  }
  function reset(value:string) {change(value);show(true);mark(undefined);}
  function close(){ show(false); mark(undefined); }
  useEffect(()=>{
    if(!lookup)return;
    let alive=true;
    const abort=new AbortController();
    const timeout=setTimeout(()=>abort.abort(),8000);
    const debounce=setTimeout(async()=>{
      try{
        const r=await fetch("/api/store-search?q="+encodeURIComponent(term),{signal:abort.signal});
        if (!r.ok) throw Error();
        const data=await r.json();
        if(!Array.isArray(data?.products)) throw Error();
        if(alive)update({term,answer:data});
      } catch { if(alive)update({term,failed:true}); }
    },170);
    return ()=>{alive=false;clearTimeout(timeout);clearTimeout(debounce);abort.abort();};
  },[lookup,term,version]);
  useLayoutEffect(()=>{
    const menu=panel.current;
    const form=input.current?.form;
    if(!visible || !menu || !form)return;
    const adjust=()=>positionMenu(form,menu);
    const view=window.visualViewport;
    const sizes=new ResizeObserver(adjust);
    const observe=()=>{
      sizes.disconnect();
      sizes.observe(form);
      document.querySelectorAll('.topbar, .store-alert, .hero-copy, '+bottomBars).forEach(el=>sizes.observe(el));
      adjust();
    };
    // The cart bar can mount or disappear after a change in another tab.
    const bars=new MutationObserver(observe);
    const shell=form.closest("main")?.parentElement;
    if(shell)bars.observe(shell,{childList:true});
    observe();
    view?.addEventListener("resize",adjust);
    view?.addEventListener("scroll",adjust);
    window.addEventListener("resize",adjust);
    window.addEventListener("scroll",adjust,{passive:true});
    return ()=>{
      sizes.disconnect();
      bars.disconnect();
      view?.removeEventListener("resize",adjust);
      view?.removeEventListener("scroll",adjust);
      window.removeEventListener("resize",adjust);
      window.removeEventListener("scroll",adjust);
    };
  },[visible]);
  useLayoutEffect(()=>{
    if(!visible || !panel.current)return;
    if(focus<0)panel.current.scrollTop=0;
    else revealSelection(panel.current);
  },[visible,term,focus,current]);
  function select(href:string,value:string,form: HTMLFormElement | null) {
    remember(value);close();form?.querySelector<HTMLInputElement>('input[name="q"]')?.blur();
    if(href.startsWith("/categoria/")) {
      try {sessionStorage.setItem("rg:submitted",href);}catch{}
    }
    router.push(href);
  }
  function renderOption(item: Option, i: number) {
    const { kind, href, text } = item;
    return <a key={optionKey(item)} href={href} role="option" aria-selected={i===focus} id={"rg-result-"+i}
      className={kind === "history" ? styles.historyOption : kind === "results" ? styles.resultsOption : undefined}
      title={kind === "history" ? text : undefined} tabIndex={-1}
      onClick={e=>{
        if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
        e.preventDefault();
        select(href, kind === "recent" ? "" : kind === "product" ? term : text, e.currentTarget.closest("form"));
      }}>
      {item.item ? <>
        {item.item.photo && (kind === "recent" ?
          <OptimizedProductImage width={46} height={46} sizes="64px" alt="" src={item.item.photo}/> :
          <img width={46} height={46} alt="" src={item.item.photo}/>)}
        <span>{text}<small>{[item.item.brand, item.item.pieces ? item.item.pieces+" un. por embalagem" : ""].filter(Boolean).join(" · ")}</small></span>
      </> : kind === "results" ? "Buscar no catálogo" : <>
        {kind === "history" ? <Clock3 size={15} aria-hidden/> : <Search size={15} aria-hidden/>}
        <span>{text}</span>
      </>}
      {kind !== "history" && <ArrowRight size={16} aria-hidden/>}
    </a>;
  }
  return <form className={styles.search} action="/categoria/all" role="search"
    onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))close()}}
    onKeyDown={e=>{
      if(composing || e.nativeEvent.isComposing || e.nativeEvent.keyCode===229)return;
      if(e.key==="Escape"){e.preventDefault();input.current?.focus();close();}
      if(e.target!==input.current)return;
      if(e.key==="ArrowDown"||e.key==="ArrowUp"){
        e.preventDefault();show(true);
        if(!visible || !options.length)return;
        const next=focus<0?(e.key==="ArrowDown"?0:options.length-1):(focus+(e.key==="ArrowDown"?1:-1)+options.length)%options.length;
        mark(optionKey(options[next]));
      }
    }}
    onSubmit={e=>{e.preventDefault();if(composing)return;
      const selected=visible && focus >= 0 ? panel.current?.querySelector<HTMLAnchorElement>('[aria-selected="true"]') : null;
      // Use the same link activation for keyboard and pointer, including the
      // storefront's existing product return link and scroll restoration.
      if(selected)selected.click();
      else select(term?results(term):"/categoria/all",term,e.currentTarget);
    }}>
    <Search size={18} aria-hidden="true"/>
    <input name="q" id="home-search-input" aria-label="Buscar por produto, marca ou código" placeholder="Buscar sérum, batom, perfume, pincel..." autoComplete="off" maxLength={120}
      role="combobox" aria-expanded={visible} aria-controls="rg-choices" aria-autocomplete="list"
      aria-activedescendant={visible&&focus>=0?"rg-result-"+focus:undefined} ref={input}
      onCompositionStart={()=>{setComposing(true);mark(undefined);}} onCompositionEnd={()=>setComposing(false)}
      value={query} onFocus={()=>show(true)} onClick={()=>show(true)} onChange={e=>reset(e.target.value)}/>
    {query && <button type="button" aria-label="Limpar busca" className={styles.clear} onClick={()=>{reset("");input.current?.focus();}}><X size={16}/></button>}
    {term?<button type="submit" className={styles.go}>Buscar</button>:<IntentLink className={styles.go} href="/categoria/all">Ver catálogo <ArrowRight size={15}/></IntentLink>}
    <div hidden={!visible} ref={panel} className={styles.options} onMouseDown={e=>e.preventDefault()}>
      {history.length>0 && <div className={styles.menuHeading}>Buscas recentes <button type="button" onClick={()=>forget()}>Limpar histórico</button></div>}
      {lookup && <div className={styles.menuHeading} role="status">{!current?"Buscando…":current.failed?"Busca indisponível":answer?.correction?"Você quis dizer…":answer?.products.length?"Produtos encontrados":"Nenhum produto encontrado. Tente outro nome ou código."}
      {current?.failed&&<button type="button" onClick={()=>{input.current?.focus();update(undefined);refresh(v=>v+1);}}>Tentar novamente</button>}</div>}
      {empty && !history.length && recent.loading && <div className={styles.menuHeading} role="status">Carregando produtos…</div>}
      <div role="listbox" aria-label="Sugestões de busca" id="rg-choices">
        {history.length > 0 && <div role="group" aria-label="Buscas recentes">
          {options.slice(0, history.length).map(renderOption)}
        </div>}
        {visited.length > 0 && <div role="group" aria-labelledby="rg-recent-search">
          <div className={styles.menuHeading} id="rg-recent-search">Vistos recentemente</div>
          {options.slice(history.length).map((item,i) => renderOption(item, i + history.length))}
        </div>}
        {defaults.length > 0 && <div role="group" aria-labelledby="rg-default-search">
          <div className={styles.menuHeading} id="rg-default-search">Sugestões de busca</div>
          {options.map(renderOption)}
        </div>}
        {lookup && options.map(renderOption)}
      </div>
      {history.length > 0 && <div className={styles.historyActions} role="group" aria-label="Remover buscas recentes">
        {history.map(value => <button key={value} type="button" aria-label={"Remover busca " + value} onClick={()=>forget(value)}>
          <X size={16} aria-hidden/>
        </button>)}
      </div>}
    </div>
  </form>;
}
