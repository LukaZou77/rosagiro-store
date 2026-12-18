"use client";

import { useEffect, useId, useRef, useState, type PointerEvent } from "react";
import { readCart, writeCart } from "./CartCount";
import { validPackInput } from "./CartEditing";
import type { CartSummaryLine } from "@/lib/cart-summary";
import { MAX_WHOLESALE_LINE_QUANTITY, MAX_WHOLESALE_ORDER_TOTAL_CENTS } from "@/lib/wholesale-order";
import styles from "./CartEditor.module.css";

export function CartQuantity({ line }: { line: CartSummaryLine }) {
  const id = useId();
  const pieces = line.packagePieces!;
  const max = Math.min(Math.floor(Math.min(line.quantityLimit, MAX_WHOLESALE_LINE_QUANTITY) / pieces),
    Math.floor(MAX_WHOLESALE_ORDER_TOTAL_CENTS / line.packagePriceCents!));
  const [draft, setDraft] = useState<{ text: string; initial: number } | null>(null);
  const [warning, setWarning] = useState("");
  const stop = useRef<(() => void) | null>(null);
  const suppress = useRef(false);
  const value = draft?.text ?? String(line.packageCount);
  const invalid = draft && !validPackInput(value, max);
  const hint = "Use um número inteiro de 1 a " + max.toLocaleString("pt-BR") + ".";
  const unit = line.referenceUnit === "lote" ? "lote" : "embalagem";
  useEffect(() => () => stop.current?.(), [line.slug, pieces, max]);

  function change(delta: number, typed?: { count: number; initial: number }) {
    const cart = readCart();
    const item = cart.find(item => item.slug === line.slug);
    if (!item || item.quantity % pieces || (typed && typed.initial * pieces !== item.quantity)) {
      setWarning("A quantidade mudou. Confira o pedido.");
      return false;
    }
    const count = typed ? typed.count : item.quantity / pieces + delta;
    if (count < 1 || count > max) return false;
    setWarning("");
    if (count * pieces !== item.quantity) {
      writeCart(cart.map(row => row.slug === line.slug ? { ...row, quantity: count * pieces } : row));
    }
    return count !== (delta > 0 ? max : 1);
  }

  function hold(event: PointerEvent<HTMLButtonElement>, delta: number) {
    if (event.button !== 0 || !event.isPrimary) return;
    stop.current?.();
    suppress.current = false;
    const button = event.currentTarget;
    const dialog = button.closest("dialog");
    const listeners = new AbortController();
    function cancel() {
      clearTimeout(timer);
      listeners.abort();
      stop.current = null;
    }
    function repeat() {
      if (!button.isConnected || button.disabled || (dialog && !dialog.open)) return cancel();
      suppress.current = true;
      if (!change(delta)) return cancel();
      timer = setTimeout(repeat, 112);
    }
    let timer = setTimeout(repeat, 420);
    stop.current = cancel;
    const options = { capture: true, signal: listeners.signal };
    for (const type of ["pointerup", "pointercancel", "pagehide", "blur"]) window.addEventListener(type, cancel, { signal: listeners.signal });
    document.addEventListener("visibilitychange", cancel, options);
    dialog?.addEventListener("close", cancel, options);
    window.addEventListener("pointermove", e => {
      if (!e.isPrimary || e.pointerType === "mouse") return;
      const rect = button.getBoundingClientRect();
      if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) {
        suppress.current = true;
        cancel();
      }
    }, options);
  }
  function step(delta: number) {
    const down = delta < 0;
    return <button type="button" aria-label={(down ? "Diminuir " : "Aumentar ") + (unit === "lote" ? "um lote" : "uma embalagem") + " de " + line.name}
      disabled={down ? line.packageCount <= 1 : line.packageCount >= max}
      onPointerDown={event => hold(event, delta)} onPointerLeave={() => stop.current?.()}
      onPointerCancel={() => stop.current?.()} onLostPointerCapture={() => stop.current?.()} onBlur={() => stop.current?.()}
      onContextMenu={event => event.preventDefault()}
      onClick={event => {
        stop.current?.();
        if (!suppress.current || !event.detail) change(delta);
        suppress.current = false;
      }}>{down ? "−" : "+"}</button>;
  }
  return <div className={styles.control}>
    <div className={"qty-control " + styles.qty}>
      {step(-1)}
      <input aria-label={(unit === "lote" ? "Lotes de " : "Embalagens de ") + line.name}
        aria-invalid={!!invalid} aria-describedby={id} type="text" inputMode="numeric" autoComplete="off"
        enterKeyHint="done" role="spinbutton" aria-valuenow={invalid ? undefined : Number(value)} aria-valuemin={1} aria-valuemax={max}
        value={value} onFocus={e => { setWarning(""); e.currentTarget.select(); }}
        onChange={e => setDraft({ text: e.target.value, initial: draft?.initial ?? line.packageCount })}
        onKeyDown={e => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            setDraft(null);
            setWarning("");
          } else if (e.key === "Enter") {
            e.preventDefault();
            e.currentTarget.blur();
          } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            const delta = e.key === "ArrowUp" ? 1 : -1;
            if (!draft) change(delta);
            else if (!invalid && Number(value) + delta >= 1 && Number(value) + delta <= max) {
              setDraft({ ...draft, text: String(Number(value) + delta) });
            }
          }
        }}
        onBlur={() => {
          if (!draft) return;
          if (invalid) setWarning(hint + " A quantidade foi mantida.");
          else change(0, { count: Number(value), initial: draft.initial });
          setDraft(null);
        }} />
      <span>{unit === "lote" ? "lote" : "emb."}</span>
      {step(1)}
    </div>
    <small className={styles.warn} role="status" id={id}>{invalid ? hint : warning}</small>
  </div>;
}
