"use client";

import { Suspense, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ArrowRight, Folder, ListPlus, ShoppingBag, Trash2 } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { notifyQuickPurchaseOpen, openQuickCart, readCart, useCart, type CartLine } from "./CartCount";
import { useContinuous, useShopScope } from "./ShopScope";
import { AdditionStatus } from "./PendingAdditions";
import { ShoppingLibrary } from "./ShoppingLibrary";
import { show } from "@/lib/shopping-library-client";
import { missingLines, parseDraft } from "@/lib/restore-shopping";
import { clearMerge, matchesMergeOwner, pendingMergeSnapshot, pendingRows } from "@/lib/pending-cart-merge";
import { useCartReview } from "./CartReview";
import { cartScope, pendingReminder, readReminder, rememberCart, saveReminder, subscribeReminder } from "./CartReminder";
import { money } from "@/lib/money";
import type { CartSummary } from "@/lib/cart-summary";
import styles from "./Purchasing.module.css";

export function ContinuousSwitch({ saveCart }: { saveCart?: () => void } = {}){
  const {enabled, ready, toggle}=useContinuous();
  return <div className={styles.mode}>
    <button type="button" role="switch" aria-checked={enabled} disabled={!ready} aria-busy={!ready}
      onClick={toggle}><i aria-hidden/> Compra contínua</button>
    <span>{enabled?"Adicione e ajuste as quantidades sem abrir o carrinho.":"O carrinho abre após cada adição."}</span>
    <button type="button" aria-label="Minhas listas" title="Minhas listas" disabled={!ready} onClick={e=>{
      const dialog=e.currentTarget.closest("dialog");
      if(dialog)dialog.querySelector<HTMLButtonElement>("header button")?.click();
      show({kind:"tab",tab:"plans"});
    }}><Folder size={16} aria-hidden/>{!saveCart && "Minhas listas"}</button>
    {saveCart && <button type="button" aria-label="Salvar pedido como lista" onClick={() => {
      const lines = readCart();
      saveCart();
      requestAnimationFrame(() => show({kind:"cart", lines}));
    }}><ListPlus size={17} aria-hidden/>Salvar lista</button>}
  </div>;
}

const routeKey="rg:from-results";
function source(){
  try {
    const state=JSON.parse(sessionStorage.getItem(routeKey)||"null");
    if(state?.target===location.pathname && typeof state.href==="string" && /^\/(?:categoria\/|promocoes(?:\?|$)|minha-selecao(?:\?aba=recentes)?$|$)/.test(state.href) && new URL(state.href, location.origin).origin===location.origin) return state.href as string;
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
  }}><ArrowLeft size={15}/>{href==="/"?"Voltar ao início":href.startsWith("/minha-selecao")?"Voltar à minha seleção":"Voltar aos resultados"}</a>;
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
      if(!/^\/(?:categoria\/|promocoes|minha-selecao$|$)/.test(location.pathname))return;
      try{
        sessionStorage.setItem(routeKey,JSON.stringify({target:link.pathname,href:location.pathname+location.search,depth:history.length,y:scrollY}));
      }catch{}
    };
    document.addEventListener("click",remember,true);
    return ()=>document.removeEventListener("click",remember,true);
  },[]);
  return null;
}

let detailCartSlot: HTMLDivElement | null = null;
const detailCartSlotListeners = new Set<() => void>();
const readDetailCartSlot = () => detailCartSlot;
const emptyDetailCartSlot = () => null;

function subscribeDetailCartSlot(listener: () => void) {
  detailCartSlotListeners.add(listener);
  return () => { detailCartSlotListeners.delete(listener); };
}

function registerDetailCartSlot(node: HTMLDivElement | null) {
  if (!node) return;
  detailCartSlot = node;
  detailCartSlotListeners.forEach(listener => listener());
  return () => {
    if (detailCartSlot !== node) return;
    detailCartSlot = null;
    detailCartSlotListeners.forEach(listener => listener());
  };
}

export function ProductCartProgressSlot() {
  return <div className={styles.detailCartSlot} ref={registerDetailCartSlot} />;
}

function MobileDetailCartProgress({ data, error }: { data: CartSummary | null; error: boolean }) {
  const needsReview = data && (!data.packageReady || data.orderLimitNotice);
  let message = error ? "Subtotal indisponível" : "Conferindo subtotal…";
  let state = error ? "error" : "loading";
  if (data) {
    if (needsReview) {
      message = "Revise os itens do carrinho";
      state = "review";
    } else if (data.minimumReached) {
      message = "Pedido mínimo atingido";
      state = "reached";
    } else {
      message = `Faltam ${money(data.remainingToMinimumCents)} para o mínimo`;
      state = "remaining";
    }
  }

  return <div className={styles.detailCart} data-detail-cart-progress={state}>
    <div className={styles.detailCartStatus} role="status">
      {data && <div className={styles.detailCartAmount}>
        {needsReview ? "Subtotal válido" : "Subtotal"} <b>{money(data.subtotalCents)}</b>
      </div>}
      <div className={styles.detailCartMessage}>{message}</div>
      {data && !needsReview && data.minimumOrderCents > 0 && (
        <progress max={data.minimumOrderCents} value={Math.min(data.subtotalCents, data.minimumOrderCents)} aria-label="Progresso do pedido mínimo" />
      )}
    </div>
    <Link className={styles.detailCartLink} href="/carrinho" prefetch={false} onClick={openQuickCart}>
      Ver carrinho <ArrowRight size={14} aria-hidden="true" />
    </Link>
  </div>;
}

const emptyCart: CartLine[] = [];
function BasketProgress({scope,detail,home}:{scope:string;detail:boolean;home:boolean}) {
  const cart=useCart(true);
  const detailSlot = useSyncExternalStore(detail ? subscribeDetailCartSlot : subscribeNone, readDetailCartSlot, emptyDetailCartSlot);
  const [drawer,setDrawer]=useState(false);
  const reminder=useSyncExternalStore(subscribeReminder,()=>readReminder(scope),()=>null);
  const merge=useSyncExternalStore(subscribeReminder,pendingMergeSnapshot,()=>null);
  const additions=home && merge ? pendingRows(merge,scope,JSON.stringify(cart)) : null;
  const draft=parseDraft(reminder);
  const diff=missingLines(draft,cart);
  const pending=cart.length>0 && reminder===pendingReminder(cart);
  const dismissed=useRef(false);
  const {summary,loading,error,refresh}=useCartReview(drawer?emptyCart:cart,0,true);
  const data=loading?null:summary;
  useEffect(()=>{
    const sync=(event:Event)=>setDrawer((event as CustomEvent<boolean>).detail);
    window.addEventListener("rg:drawer",sync);
    return ()=>window.removeEventListener("rg:drawer",sync);
  },[]);
  useEffect(()=>{
    if(data && JSON.stringify(readCart())===JSON.stringify(cart)) rememberCart(scope,cart,data);
    const persist=()=>{
      if(!dismissed.current) rememberCart(scope,readCart(),data,true);
    };
    window.addEventListener("pagehide",persist);
    return ()=>window.removeEventListener("pagehide",persist);
  },[scope,cart,data]);
  const packs=data?.lines.reduce((sum,row)=>sum+row.packageCount,0)??0;
  const count=diff.length?draft.length:cart.length;
  const note=diff.length?"Confira os preços atuais":error?"Resumo indisponível":!data?"Atualizando…":
    data.packageReady?money(data.subtotalCents):"Revise os itens";
  function dismiss(){
    if(scope!==cartScope() || reminder!==readReminder(scope))return;
    dismissed.current=true;
    saveReminder(scope,null);
  }
  return <>
    {merge && additions && <aside className={styles.resume} data-resume-merge aria-label="Seleção pendente">
      <ShoppingBag size={20} aria-hidden />
      <div><b>Falta confirmar sua seleção</b>
        <small>As alterações ainda não foram aplicadas ao carrinho.</small>
      </div>
      <button type="button" onClick={()=>{
        const restoreCart=JSON.stringify(readCart());
        if(merge!==pendingMergeSnapshot() || !matchesMergeOwner(scope,cartScope()) || !pendingRows(merge,scope,restoreCart))return;
        show({kind:"review",name:"Revisar carrinho",rows:additions,restoreCart,pendingMerge:merge});
      }}>Retomar seleção <ArrowRight size={16} aria-hidden /></button>
      <button aria-label="Dispensar seleção pendente" type="button" onClick={()=>clearMerge(merge)}><Trash2 size={17} aria-hidden /></button>
    </aside>}
    {home && (!additions || diff.length>0) && (draft.length>0 || pending) && <aside className={styles.resume}>
      <ShoppingBag size={20}/>
      <div><b>{diff.length?"Compra salva":"Continue sua compra"}</b><small>{count} {count===1?"produto":"produtos"} · {note}</small></div>
      <button type="button" onClick={()=>{
        if(scope!==cartScope() || reminder!==readReminder(scope))return;
        const lines=missingLines(draft,readCart());
        if(lines.length) window.dispatchEvent(new CustomEvent("rg:review",{detail:{lines,title:"Revisar carrinho"}}));
        else notifyQuickPurchaseOpen();
      }}>{diff.length&&cart.length?"Revisar e combinar":"Revisar carrinho"} <ArrowRight size={16}/></button>
      <button aria-label="Dispensar lembrete de compra" type="button" onClick={dismiss}><Trash2 size={17}/></button>
    </aside>}
    {detail && detailSlot && cart.length > 0 && createPortal(<MobileDetailCartProgress data={data} error={error} />, detailSlot)}
    {!!cart.length && <div className={styles.dock} data-detail={detail}>
      {data ? <><div aria-live="polite"><small>{packs} {packs===1?"embalagem":"embalagens"}</small><strong>{money(data.subtotalCents)}</strong></div>
        <div className={styles.meter}>{!data.packageReady?"Revise os itens":data.minimumReached?"Mínimo atingido":"Faltam "+money(data.remainingToMinimumCents)+" para o mínimo"}
          <progress max={data.minimumOrderCents||1} value={Math.min(data.subtotalCents,data.minimumOrderCents)} aria-label="Progresso do pedido mínimo"/></div></> :
      error?<button type="button" onClick={refresh}>Tentar novamente</button>:<span role="status">Atualizando…</span>}
      <button type="button" onClick={notifyQuickPurchaseOpen}><ShoppingBag size={17}/>Ver carrinho <ArrowRight size={16}/></button>
    </div>}
  </>;
}

// Match the mobile tab bar. On desktop, brand pages keep the floating order button.
const mobileBrandWidth = "(max-width: 959px)";
function subscribeBrandWidth(notify: () => void) {
  const query = window.matchMedia(mobileBrandWidth);
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
}
const isMobileBrandWidth = () => window.matchMedia(mobileBrandWidth).matches;
const noBrandDock = () => false;

export function StoreEnhancements(){
  const scope=useShopScope();
  const path=usePathname();
  const detail=path.startsWith("/produto/");
  const brand = path === "/marcas" || path.startsWith("/marcas/");
  const brandDock = useSyncExternalStore(
    brand ? subscribeBrandWidth : subscribeNone,
    brand ? isMobileBrandWidth : noBrandDock,
    noBrandDock
  );
  const eligible=brandDock||path==="/"||detail||path==="/promocoes"||path==="/minha-selecao"||path.startsWith("/categoria/");
  return <>
    <Suspense fallback={null}><Navigation/></Suspense>
    <AdditionStatus/>
    <ShoppingLibrary/>
    {scope&&eligible?<BasketProgress key={scope} scope={scope} detail={detail} home={path==="/"}/>:null}
  </>;
}
