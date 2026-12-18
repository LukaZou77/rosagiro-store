"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Clock3, Search, X } from "lucide-react";
import { useShopScope, readStore, saveStore } from "./ShopScope";
import type { SearchAnswer } from "@/lib/store-search";
import styles from "./StoreSearch.module.css";

function historyTerms(key:string): string[] {
  try {
    const list = JSON.parse(readStore(key) || "[]");
    return Array.isArray(list) ? list.filter(item=>typeof item==="string" && item.length<=120).slice(0,6) : [];
  } catch { return []; }
}
const results=(term:string)=>"/categoria/all?q=" + encodeURIComponent(term);
export function StoreSearch() {
  const scope=useShopScope();
  const router=useRouter();
  const key="rg:search:"+scope;
  const [query, change]=useState("");
  const [open, show]=useState(false);
  const [focus, mark]=useState(-1);
  const [version, refresh]=useState(0);
  const [response, update]=useState<{term:string; answer?:SearchAnswer; failed?:boolean}>();
  const [above, flip]=useState(false);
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
  const history=open && scope && !term ? historyTerms(key) : [];
  const lookup = open && term.length>1;
  const current=response?.term===term ? response : undefined;
  const answer=current?.answer;
  const visible=!!(open && (lookup || history.length));
  const options: {text:string; href:string; kind:string; item?:SearchAnswer["products"][number]}[]=[
    ...history.map(text=>({text,href:results(text),kind:"history"})),
    ...(answer?.correction?[{text:answer.correction,href:results(answer.correction),kind:"suggestion"}]:[]),
    ...(answer?.products??[]).map(item=>({text:item.name,href:"/produto/"+item.slug,kind:"product",item})),
    ...(lookup?[{text:term,href:results(term),kind:"results"}]:[])
  ];
  function remember(value:string) {
    const clean=value.trim().slice(0,120);
    if(scope && clean) saveStore(key,JSON.stringify([clean,...historyTerms(key).filter(x=>x!==clean)].slice(0,6)));
  }
  function reset(value:string) {change(value);show(true);mark(-1);}
  function close(){ show(false); mark(-1); }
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
        if(alive){update({term,answer:data});mark(-1);}
      } catch { if(alive)update({term,failed:true}); }
    },170);
    return ()=>{alive=false;clearTimeout(timeout);clearTimeout(debounce);abort.abort();};
  },[lookup,term,version]);
  useEffect(()=>{
    if(!visible)return;
    const adjust=()=>{
      const bounds=input.current?.getBoundingClientRect();
      const view=window.visualViewport;
      if(!bounds)return;
      const top=bounds.top-(view?.offsetTop??0),bottom=(view?.height??innerHeight)-top-bounds.height;
      const up=bottom<155 && top>bottom;
      flip(up);
      panel.current?.style.setProperty("--space",Math.max(100,Math.max(up?top:bottom,0)-22)+"px");
    };
    adjust();
    visualViewport?.addEventListener("resize",adjust);
    window.addEventListener("scroll",adjust,{passive:true});
    return ()=>{visualViewport?.removeEventListener("resize",adjust); window.removeEventListener("scroll",adjust);};
  },[visible]);
  function select(href:string,value:string) {
    remember(value);close();input.current?.blur();
    if(href.startsWith("/categoria/")) {
      try {sessionStorage.setItem("rg:submitted",href);}catch{}
    }
    router.push(href);
  }
  return <form className={styles.search} action="/categoria/all" role="search"
    onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))close()}}
    onKeyDown={e=>{
      if(e.nativeEvent.isComposing)return;
      if(e.key==="Escape"){e.preventDefault();input.current?.focus();close();}
      if(e.target!==input.current)return;
      if(e.key==="ArrowDown"||e.key==="ArrowUp"){
        e.preventDefault();show(true);
        if(!visible)return;
        const next=focus<0?(e.key==="ArrowDown"?0:options.length-1):(focus+(e.key==="ArrowDown"?1:-1)+options.length)%options.length;
        mark(next);document.getElementById("rg-result-"+next)?.scrollIntoView({block:"nearest"});
      }
    }}
    onSubmit={e=>{e.preventDefault();const item=visible?options[focus]:null;
      if(item)select(item.href,item.kind==="product"?term:item.text);
      else select(term?results(term):"/categoria/all",term);
    }}>
    <Search size={18} aria-hidden="true"/>
    <input name="q" id="home-search-input" aria-label="Buscar por produto, marca ou código" placeholder="Buscar sérum, batom, perfume, pincel..." autoComplete="off" maxLength={120}
      role="combobox" aria-expanded={visible} aria-controls="rg-choices" aria-autocomplete="list"
      aria-activedescendant={visible&&focus>=0?"rg-result-"+focus:undefined} ref={input}
      value={query} onFocus={()=>show(true)} onClick={()=>show(true)} onChange={e=>reset(e.target.value)}/>
    {query && <button type="button" aria-label="Limpar busca" className={styles.clear} onClick={()=>{reset("");input.current?.focus();}}><X size={16}/></button>}
    {term?<button type="submit" className={styles.go}>Buscar</button>:<Link className={styles.go} href="/categoria/all">Ver catálogo <ArrowRight size={15}/></Link>}
    <div hidden={!visible} ref={panel} className={styles.options} data-above={above}>
      {history.length>0?<div>Buscas recentes <button type="button" onClick={()=>{saveStore(key,null);input.current?.focus();close()}}>Limpar histórico</button></div>:
      <div role="status">{!current?"Buscando…":current.failed?"Busca indisponível":answer?.correction?"Você quis dizer…":answer?.products.length?"Produtos encontrados":"Nenhum produto encontrado. Tente outro nome ou código."}
      {current?.failed&&<button type="button" onClick={()=>{input.current?.focus();update(undefined);refresh(v=>v+1);}}>Tentar novamente</button>}</div>}
      <div role="listbox" aria-label="Sugestões de busca" id="rg-choices">
      {options.map((item,i)=><a key={item.kind+item.href} href={item.href} role="option" aria-selected={i===focus} id={"rg-result-"+i}
        onMouseDown={e=>e.preventDefault()} onClick={e=>{if(e.ctrlKey||e.metaKey||e.shiftKey)return;e.preventDefault();select(item.href,item.kind==="product"?term:item.text)}}>
        {item.item ? <>
          {item.item.photo&&<img width={46} height={46} alt="" src={item.item.photo}/>}
          <span>{item.text}<small>{item.item.brand}{item.item.pieces ? " · "+item.item.pieces+" un. por embalagem":""}</small></span>
        </>:item.kind==="results"?"Buscar no catálogo":<><Clock3 size={15}/>{item.text}</>}
        <ArrowRight size={16}/>
      </a>)}
      </div>
    </div>
  </form>;
}
