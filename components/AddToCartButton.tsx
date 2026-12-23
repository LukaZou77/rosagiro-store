"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, Minus, Plus } from "lucide-react";
import { notifyQuickPurchaseOpen, readCart, sameCartLine, useLineQuantity, writeCart } from "./CartCount";
import { isTemporaryCartOwner, useCustomerSession, type CustomerSession } from "./CustomerSession";
import { useContinuous } from "./ShopScope";
import { addPack, changedMessage, checking, useChecking } from "./PendingAdditions";
import { cartScope } from "./CartReminder";
import styles from "./Purchasing.module.css";

type Adjustment = { slug: string; pieces: number; from: number; delta: -1 | 1 };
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
  const busy = useChecking(slug);
  const [error, setError] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const target = useRef<HTMLButtonElement>(null);
  const decreaseButton = useRef<HTMLButtonElement>(null);
  const moveFocus = useRef(false);
  const step = enabled && !disabled && !wide && !reference && count > 0 && count % quantity === 0;

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  useLayoutEffect(()=>{
    if(moveFocus.current && !busy){
      target.current?.focus({preventScroll:true});
      moveFocus.current=false;
    }
  },[step, busy]);

  function adjust(action: Adjustment, trigger: HTMLButtonElement, session: CustomerSession | null) {
    if (checking(slug) || disabled) return;
    const cart = readCart();
    const line = cart.find(item => sameCartLine(item, slug));
    const current = line?.quantity ?? 0;
    if (action.slug !== slug || action.pieces !== quantity || action.from !== current) {
      setError(changedMessage);
      return;
    }
    setError("");
    setFeedback("");
    if (current % quantity !== 0) {
      // Review the old quantity. Rounding it and adding another pack would
      // change the order twice without the buyer's permission.
      notifyQuickPurchaseOpen();
      return;
    }
    if (action.delta < 0) {
      if (!line || current < quantity) return;
      line.quantity = current - quantity;
      moveFocus.current = !line.quantity && document.activeElement === decreaseButton.current;
      writeCart(cart);
      return;
    }
    if (!session || current + quantity > quantityLimit) {
      setError("Confira a quantidade disponível no carrinho.");
      return;
    }
    const owner = "customer:" + session.id;
    if (cartScope() !== owner && !isTemporaryCartOwner(owner)) {
      setError("Confira sua identificação antes de adicionar.");
      return;
    }
    void addPack({ slug, owner, from: current, pieces: quantity, limit: quantityLimit, hadCart: cart.length > 0,
      price: expectedPriceCents, started: Date.now(), reference, item: analyticsItem }, trigger, drawer => {
      moveFocus.current = !drawer && !current && document.activeElement === trigger && trigger === target.current;
      setFeedback(confirmationLabel);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setFeedback(""), 950);
    });
  }
  function run(button: HTMLButtonElement, adjustment: Adjustment) {
    if(busy || disabled)return;
    const action = (session: CustomerSession | null) => { void adjust(adjustment, button, session); };
    if (adjustment.delta < 0 || requireCustomerSession({ intent: "add_to_cart", onSuccess: action, trigger: button })) {
      action(customer);
    }
  }
  const change = (delta: -1 | 1): Adjustment => ({ delta, slug, pieces: quantity, from: count });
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
      {error}
    </small>}
  </>;
}
