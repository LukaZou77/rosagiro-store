"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, Minus, Plus } from "lucide-react";
import { recordPackages, notifyQuickPurchaseOpen, readCart, sameCartLine, useLineQuantity, writeCart } from "./CartCount";
import { useCustomerSession, type CustomerSession } from "./CustomerSession";
import { trackProductEvent } from "./ProductAnalyticsTracker";
import { useContinuous } from "./ShopScope";
import type { CartSummary } from "@/lib/cart-summary";
import { addWholesalePackageQuantity } from "@/lib/wholesale-order";
import { trackShoppingStage } from "@/lib/shopping-journey-client";
import { money } from "@/lib/money";
import { continuousEnabled } from "@/lib/shop-preferences";
import styles from "./Purchasing.module.css";

const pending = new Set<string>();
type Adjustment = { slug: string; pieces: number; from: number; delta: -1 | 1 };
const changedMessage = "O carrinho mudou. Confira a quantidade antes de continuar.";
export function AddToCartButton({
  slug, quantity, quantityLimit, label = "Adicionar", confirmationLabel = "Adicionado",
  unavailableLabel = "Sem estoque", wide = false, disabled = false,
  analyticsItem, reference, expectedPriceCents
}: {
  slug: string; quantity: number; quantityLimit: number; label?: string; confirmationLabel?: string;
  unavailableLabel?: string; wide?: boolean; disabled?: boolean; expectedPriceCents?: number | null;
  reference?: { slug: string; skuId: string | null; code: string };
  analyticsItem?: { name?: string; brand?: string; category?: string; priceCents?: number };
}) {
  const { customer, requireCustomerSession } = useCustomerSession();
  const { enabled } = useContinuous();
  const count = useLineQuantity(slug);
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState<Adjustment | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const live = useRef<AbortController | null>(null);
  const target = useRef<HTMLButtonElement>(null);
  const decreaseButton = useRef<HTMLButtonElement>(null);
  const moveFocus = useRef(false);
  const step = enabled && !disabled && !wide && !reference && count > 0 && count % quantity === 0;

  useEffect(() => () => {
    live.current?.abort();
    if (timer.current) clearTimeout(timer.current);
  }, []);
  useLayoutEffect(()=>{
    if(moveFocus.current && !busy){
      target.current?.focus({preventScroll:true});
      moveFocus.current=false;
    }
  },[step, busy]);

  async function adjust(action: Adjustment, trigger: HTMLButtonElement, session: CustomerSession | null) {
    if (pending.has(slug) || disabled) return;
    setRetry(null);
    const { delta, from } = action;
    const cart = readCart();
    const current = cart.find(item=>sameCartLine(item,slug))?.quantity ?? 0;
    // Another tab may have edited the cart before its storage event arrived.
    if (action.slug !== slug || action.pieces !== quantity || from !== current) {
      setError(changedMessage);
      return;
    }
    const next = delta < 0 ? Math.max(0,current - quantity) : addWholesalePackageQuantity(current,quantity,quantityLimit);
    if (!Number.isSafeInteger(next) || next === current || Math.abs(next-current)!==quantity) {
      setError("Confira a quantidade disponível no carrinho.");return;
    }
    const controller = new AbortController();
    pending.add(slug);live.current=controller;
    setBusy(true);setError("");setFeedback("");
    const timeout = setTimeout(()=>controller.abort(),10000);
    try {
      if (delta>0) {
        // This request is read-only. A cancelled or ambiguous response never commits a change.
        const response = await fetch("/api/cart/summary",{method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify({items:[{slug,quantity:next}],summaryOnly:true}),signal:controller.signal});
        if(!response.ok) throw Error();
        const data:CartSummary=await response.json();
        const line=data.lines[0];
        if(!line || line.slug!==slug || line.requestedQuantity!==next || controller.signal.aborted)throw Error();
        if(!line.available || !line.packageValid || line.packagePieces!==quantity || !line.packagePriceCents || data.orderLimitNotice){
          setError(line.warning || data.orderLimitNotice || "Embalagem alterada. Atualize a página.");return;
        }
        recordPackages([line]);
        if(expectedPriceCents && line.packagePriceCents!==expectedPriceCents){
          if (!window.confirm("O preço por embalagem passou de "+money(expectedPriceCents)+" para "+money(line.packagePriceCents)+". Confirmar o novo valor?"))return;
        }
      }
      const latest=readCart();
      const line=latest.find(item=>sameCartLine(item,slug));
      if ((line?.quantity??0)!==current) {setError(changedMessage);return;}
      if(line)line.quantity=next;
      else latest.push({slug,quantity:next});
      const openDrawer = delta > 0 && !continuousEnabled(session ? "customer:" + session.id : "guest");
      moveFocus.current = !openDrawer && document.activeElement === trigger && (
        (current === 0 && trigger === target.current) || (next === 0 && trigger === decreaseButton.current)
      );
      writeCart(latest);
      if (delta>0) {
        setFeedback(confirmationLabel);
        if(timer.current) clearTimeout(timer.current);
        timer.current=setTimeout(()=>setFeedback(""),950);
        if (openDrawer) notifyQuickPurchaseOpen();
        try {
          trackShoppingStage("cart_add");
          trackProductEvent({type:"ADD_TO_CART",slug:reference?.slug??slug,skuId:reference?.skuId??null,quantity,item:analyticsItem});
        } catch { /* Telemetry must not prompt a second purchase. */ }
      }
    } catch {
      const latest = readCart().find(item => sameCartLine(item, slug))?.quantity ?? 0;
      if (latest === from) {
        setRetry(action);
        setError("Não foi possível atualizar.");
      } else {
        setError(changedMessage);
      }
    } finally {
      clearTimeout(timeout);pending.delete(slug);live.current=null;setBusy(false);
    }
  }
  function run(button: HTMLButtonElement, adjustment: Adjustment) {
    if(busy || disabled)return;
    const action = (session: CustomerSession | null) => { void adjust(adjustment, button, session); };
    if (adjustment.delta < 0 || requireCustomerSession({ intent: "add_to_cart", onSuccess: action, trigger: button })) {
      action(customer);
    }
  }
  const change = (delta: -1 | 1): Adjustment => ({ delta, slug, pieces: quantity, from: count });
  const stale = retry && (retry.slug !== slug || retry.pieces !== quantity || retry.from !== count);
  const name=reference?.code||analyticsItem?.name||slug;
  return <>
    {step ? <div className={styles.step} role="group" aria-label={"Quantidade de "+name} aria-busy={busy}>
      <button type="button" ref={decreaseButton} aria-label={"Diminuir "+name} disabled={busy} onClick={e=>run(e.currentTarget,change(-1))}><Minus size={16}/></button>
      <span aria-live="polite">{feedback&&<Check aria-hidden size={13}/>}{count/quantity} emb.</span>
      <button type="button" ref={target} aria-label={"Aumentar "+name} aria-disabled={busy} onClick={e=>run(e.currentTarget,change(1))}><Plus size={16}/></button>
    </div> :
    <button ref={target} aria-live="polite" aria-busy={busy} aria-disabled={disabled||busy}
      aria-label={reference?label+" · "+reference.code:undefined}
      className={(wide?"button primary wide ":"")+styles.add} data-confirmed={!!feedback}
      disabled={disabled} type="button" onClick={e=>run(e.currentTarget,change(1))}>
      {disabled?unavailableLabel:busy?"Conferindo…":feedback?<><Check size={16}/>{feedback}</>:label}
    </button>}
    {error&&<small className={styles.error} role="alert">
      {stale ? changedMessage : error}
      {retry && !stale && !disabled && <> <button type="button" onClick={e=>run(e.currentTarget,retry)}>Tentar novamente</button></>}
    </small>}
  </>;
}
