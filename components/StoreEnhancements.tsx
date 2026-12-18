"use client";

import { Suspense, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowLeft, ArrowRight, Folder, ShoppingBag, Trash2 } from "lucide-react";
import { usePathname, useSearchParams } from "next/navigation";
import { recordPackages, notifyQuickPurchaseOpen, readCart, useCart } from "./CartCount";
import { useContinuous, useShopScope, readStore, saveStore } from "./ShopScope";
import { ShoppingLibrary } from "./ShoppingLibrary";
import { show } from "@/lib/shopping-library-client";
import { missingLines, parseDraft, type DraftLine } from "@/lib/restore-shopping";
import type { CartSummary } from "@/lib/cart-summary";
import { money } from "@/lib/money";
import styles from "./Purchasing.module.css";

export function ContinuousSwitch(){
  const {enabled,toggle}=useContinuous();
  return <div className={styles.mode}>
    <button type="button" role="switch" aria-checked={enabled} onClick={toggle}><i aria-hidden/> Compra contínua</button>
    <span>{enabled?"Adicione e ajuste as quantidades sem abrir o carrinho.":"O carrinho abre após cada adição."}</span>
    <button type="button" onClick={e=>{
      const dialog=e.currentTarget.closest("dialog");
      if(dialog)dialog.querySelector<HTMLButtonElement>("header button")?.click();
      show({kind:"tab",tab:"plans"});
    }}><Folder size={16}/> Minhas listas</button>
  </div>;
}

const routeKey="rg:from-results";
function source(){
  try {
    const state=JSON.parse(sessionStorage.getItem(routeKey)||"null");
    if(state?.target===location.pathname && typeof state.href==="string" && /^\/(?:categoria\/|promocoes(?:\?|$)|$)/.test(state.href) && new URL(state.href, location.origin).origin===location.origin) return state.href as string;
  }catch{}
  return "";
}
const subscribeNone=()=>()=>{};
export function ReturnToResults(){
  const href=useSyncExternalStore(subscribeNone,source,()=>"");
  if(!href)return null;
  return <a href={href} className={styles.back} onClick={e=>{
    if(e.ctrlKey||e.metaKey||e.shiftKey)return;
    try {
      const state=JSON.parse(sessionStorage.getItem(routeKey)||"null");
      if(state?.href===href && state.target===location.pathname && history.length===state.depth+1){
        e.preventDefault();history.back();
      }
    }catch{}
  }}><ArrowLeft size={15}/>{href==="/"?"Voltar ao início":"Voltar aos resultados"}</a>;
}

function Navigation(){
  const path=usePathname();
  const query=useSearchParams();
  useEffect(()=>{
    try{
      const href=location.pathname+location.search;
      const state=JSON.parse(sessionStorage.getItem(routeKey)||"null");
      const submitted=sessionStorage.getItem("rg:submitted");
      if(submitted)sessionStorage.removeItem("rg:submitted");
      if(submitted && new URL(submitted,location.origin).searchParams.get("q")===query.get("q") && path.startsWith("/categoria/")){
        requestAnimationFrame(()=>document.querySelector(".catalog-results-title")?.scrollIntoView({block:"start"}));
      }else if(state?.href===href && Number.isFinite(state.y) && !location.hash){
        const y=state.y;
        sessionStorage.removeItem(routeKey);
        const raf=requestAnimationFrame(()=>window.scrollTo({top:y,behavior:"instant"}));
        return ()=>cancelAnimationFrame(raf);
      }
    }catch{}
  },[path,query]);
  useEffect(()=>{
    const remember=(e:MouseEvent)=>{
      const link=(e.target as Element)?.closest<HTMLAnchorElement>("a[href]");
      if(!link||link.origin!==location.origin||!link.pathname.startsWith("/produto/"))return;
      if(!/^\/(?:categoria\/|promocoes|$)/.test(location.pathname))return;
      try{
        sessionStorage.setItem(routeKey,JSON.stringify({target:link.pathname,href:location.pathname+location.search,depth:history.length,y:scrollY}));
      }catch{}
    };
    document.addEventListener("click",remember,true);
    return ()=>document.removeEventListener("click",remember,true);
  },[]);
  return null;
}

function BasketProgress({scope,detail,home}:{scope:string;detail:boolean;home:boolean}) {
  const cart=useCart(true);
  const key="rg:draft:"+scope;
  const [draft,setDraft]=useState(()=>parseDraft(readStore(key)));
  const [review,setReview]=useState<{key:string;summary?:CartSummary}>();
  const [attempt,retry]=useState(0);
  const [drawer,setDrawer]=useState(false);
  const snapshot=JSON.stringify(cart);
  const approved=useRef<DraftLine[]>([]);
  useEffect(()=>{
    const sync=(event:Event)=>setDrawer((event as CustomEvent<boolean>).detail);
    window.addEventListener("rg:drawer",sync);
    return ()=>window.removeEventListener("rg:drawer",sync);
  },[]);
  useEffect(()=>{
    if(drawer||!cart.length)return;
    let alive=true;
    const abort=new AbortController();
    const until=setTimeout(()=>abort.abort(),12000);
    const timer=setTimeout(async()=>{
      try {
        const resp=await fetch("/api/cart/summary",{method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify({items:cart,summaryOnly:true}),signal:abort.signal});
        if(!resp.ok)throw Error();
        const summary:CartSummary=await resp.json();
        if(!alive)return;
        recordPackages(summary.lines);
        approved.current=summary.lines.flatMap(line=>line.packageValid&&line.available&&line.packagePieces&&line.packagePriceCents?
          [{slug:line.slug,name:line.name,quantity:line.quantity,packagePriceCents:line.packagePriceCents,packagePieces:line.packagePieces}]:[]);
        setReview({key:snapshot,summary});
      }catch{if(alive)setReview({key:snapshot});}
    },155);
    return ()=>{alive=false;clearTimeout(timer);clearTimeout(until);abort.abort();};
  },[cart,snapshot,attempt,drawer]);
  useEffect(()=>{
    const persist=()=>{
      const rows=approved.current;
      const latest=readCart();
      if(!latest.length || !rows.length || rows.length!==latest.length || missingLines(rows,latest).length)return;
      const remaining=missingLines(parseDraft(readStore(key)),latest);
      if(!remaining.length) saveStore(key,JSON.stringify(rows));
    };
    const changed=()=>{
      const latest=readCart();
      if (!latest.length) {saveStore(key,null);setDraft([]);approved.current=[];return;}
      const old=parseDraft(readStore(key));
      if (old.length) {
        const next=old.flatMap(row=>{
          const line=latest.find(item=>item.slug===row.slug);
          return line?[{...row,quantity:Math.min(row.quantity,line.quantity)}]:[];
        });
        saveStore(key,JSON.stringify(next));
        setDraft(next);
      }
    };
    window.addEventListener("pagehide",persist);
    window.addEventListener("bela-viva-cart-changed",changed);
    return ()=>{window.removeEventListener("pagehide",persist);window.removeEventListener("bela-viva-cart-changed",changed);};
  },[key]);
  const data=review?.key===snapshot?review.summary:undefined;
  const packs=data?.lines.reduce((sum,row)=>sum+row.packageCount,0)??0;
  const diff=missingLines(draft,cart);
  function dismiss(){saveStore(key,null);setDraft([]);}
  return <>
    {home && draft.length>0 && <aside className={styles.resume}>
      <ShoppingBag size={20}/>
      <div><b>Continue sua compra</b><small>{draft.length} {draft.length===1?"produto":"produtos"} · {money(draft.reduce((v,row)=>v+row.quantity/row.packagePieces*row.packagePriceCents,0))}</small></div>
      <button type="button" onClick={()=>{
        const lines=missingLines(draft,readCart());
        if(lines.length) window.dispatchEvent(new CustomEvent("rg:review",{detail:{lines,title:"Revisar carrinho"}}));
        else notifyQuickPurchaseOpen();
      }}>{diff.length&&cart.length?"Revisar e combinar":"Revisar carrinho"} <ArrowRight size={16}/></button>
      <button aria-label="Dispensar lembrete de compra" type="button" onClick={dismiss}><Trash2 size={17}/></button>
    </aside>}
    {!!cart.length && <div className={styles.dock} data-detail={detail}>
      {data ? <><div aria-live="polite"><small>{packs} {packs===1?"embalagem":"embalagens"}</small><strong>{money(data.subtotalCents)}</strong></div>
        <div className={styles.meter}>{!data.packageReady?"Revise os itens":data.minimumReached?"Mínimo atingido":"Faltam "+money(data.remainingToMinimumCents)+" para o mínimo"}
          <progress max={data.minimumOrderCents||1} value={Math.min(data.subtotalCents,data.minimumOrderCents)} aria-label="Progresso do pedido mínimo"/></div></> :
      review?.key===snapshot?<button type="button" onClick={()=>retry(n=>n+1)}>Tentar novamente</button>:<span role="status">Atualizando…</span>}
      <button type="button" onClick={notifyQuickPurchaseOpen}><ShoppingBag size={17}/>Ver carrinho <ArrowRight size={16}/></button>
    </div>}
  </>;
}

export function StoreEnhancements(){
  const scope=useShopScope();
  const path=usePathname();
  const detail=path.startsWith("/produto/");
  const eligible=path==="/"||detail||path==="/promocoes"||path.startsWith("/categoria/");
  return <>
    <Suspense fallback={null}><Navigation/></Suspense>
    <ShoppingLibrary/>
    {scope&&eligible?<BasketProgress key={scope} scope={scope} detail={detail} home={path==="/"}/>:null}
  </>;
}
