"use client";

import Link from "next/link";
import { Clock3, ListPlus, Trash2 } from "lucide-react";
import { memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { completionPlans, type CompletionPlan } from "@/lib/cart-completion-plans";
import type { CartSummary, CartSummaryLine } from "@/lib/cart-summary";
import { money } from "@/lib/money";
import { trackShoppingStage } from "@/lib/shopping-journey-client";
import { cartContentsLabel, isKitDisplay, isStoreSalesLot, referenceQuantityUnit, salesLotNote } from "@/lib/store-sales-lot";
import { roundUpToWholesalePackage } from "@/lib/wholesale-order";
import { normalizeCartLines, readCart, writeCart, type CartLine } from "./CartCount";
import { applyEdits, edit, matchesQuote, type Basket, type CartEdit } from "./CartEditing";
import { CartInquiry } from "./CartInquiry";
import { CartPlanPicker } from "./CartPlanPicker";
import { CartQuantity } from "./CartQuantity";
import { reviewCart, useCartReview } from "./CartReview";
import { OptimizedProductImage } from "./OptimizedProductImage";
import { readStore, saveStore, useShopScope } from "./ShopScope";
import styles from "./CartEditor.module.css";

const laterEvent = "rg:later-changed";
const noLines = () => "[]";
function subscribe(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(laterEvent, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(laterEvent, callback);
  };
}
function readLater(key: string) {
  return key ? readStore(key) ?? "[]" : "[]";
}
function parseLater(raw: string) {
  try { return normalizeCartLines(JSON.parse(raw)); }
  catch { return []; }
}

function saveChanges(key: string, before: Basket, next: Basket) {
  if (JSON.stringify(readCart()) !== JSON.stringify(before.cart)) return false;
  const previous = readLater(key);
  if (JSON.stringify(parseLater(previous)) !== JSON.stringify(before.later)) return false;
  const changed = JSON.stringify(before.later) !== JSON.stringify(next.later);
  try {
    if (changed) {
      if (!key) return false;
      saveStore(key, JSON.stringify(next.later));
    }
    if (JSON.stringify(before.cart) !== JSON.stringify(next.cart)) writeCart(next.cart);
    if (changed) window.dispatchEvent(new Event(laterEvent));
    return true;
  } catch {
    if (changed) {
      saveStore(key, previous);
    }
    return false;
  }
}

export function adjustedQuantity(line: CartSummaryLine) {
  if ((line.available && line.packageValid) || !line.active || !line.packagePriceCents) return 0;
  const next = roundUpToWholesalePackage(line.requestedQuantity, line.packagePieces, line.quantityLimit);
  return next !== line.requestedQuantity ? next : 0;
}

type RowProps = {
  line: CartSummaryLine;
  drawer: boolean;
  selected: boolean;
  editing: boolean;
  toggle: (slug: string) => void;
  move: (rows: CartLine[], save: boolean) => void;
  close?: () => void;
};

const CartRow = memo(function CartRow({ line, drawer, selected, editing, toggle, move, close }: RowProps) {
  const pieces = line.packagePieces;
  const adjusted = adjustedQuantity(line);
  const lot = line.referenceUnit === "lote";
  const issue = !line.available || !line.packageValid;
  const rows = [{ slug: line.slug, quantity: line.requestedQuantity }];
  const image = line.image
    ? <OptimizedProductImage src={line.image} alt={line.name} width={drawer ? 72 : 80} height={drawer ? 86 : 96} sizes={drawer ? "72px" : "80px"} />
    : <div className="quick-line-placeholder" aria-hidden="true" />;
  const href = "/produto/" + line.slug;
  return <article className={(drawer ? "quick-line " : "cart-row ") + styles.row + (selected ? " " + styles.selected : "")}
    id={issue && !drawer ? "cart-item-" + line.slug : undefined} tabIndex={issue ? -1 : undefined} aria-label={line.name}>
    {editing ? <label className={styles.check}>
      {image}<input type="checkbox" checked={selected} onChange={() => toggle(line.slug)} aria-label={"Selecionar " + line.name} />
    </label> : line.active ? <Link href={href} onClick={close} aria-label={"Ver " + line.name}>{image}</Link> : image}
    <div className={drawer ? "quick-line-info" : undefined}>
      {line.brandName && <span>{line.brandName}</span>}
      <strong>{editing ? <button type="button" aria-pressed={selected} onClick={() => toggle(line.slug)}>{line.name}</button>
        : line.active ? <Link href={href} onClick={close}>{line.name}</Link> : line.name}</strong>
      {drawer ? <small>{line.referencePath ? "Escolha a referência" : line.catalogConfirmationRequired ? "Sob consulta"
        : line.packagePriceCents !== null ? money(line.packagePriceCents) + " por " + (line.referenceUnit ?? "embalagem")
        : line.available ? money(line.priceCents) : "Indisponível"}</small>
        : line.packagePriceCents && pieces ? <small>{money(line.packagePriceCents)} por {line.referenceUnit ?? "embalagem"} · aprox. {money(line.priceCents)} por {isKitDisplay(line.slug, pieces) ? "kit" : "unidade"}</small> : null}
      {pieces ? <small>
        {lot ? line.packageValid ? line.packageCount + (line.packageCount === 1 ? " lote" : " lotes") + " · " + line.requestedQuantity + " " + referenceQuantityUnit(line.slug)
          : "Lote com " + pieces + " " + referenceQuantityUnit(line.slug)
          : line.packageValid ? line.packageCount + (line.packageCount === 1 ? " embalagem fechada" : " embalagens fechadas") + " · " + cartContentsLabel(line.slug, line.requestedQuantity, pieces)
          : "Embalagem fechada com " + pieces + (pieces === 1 ? " unidade" : " unidades")}
      </small> : null}
      {!drawer && pieces ? <small>{line.chosenReference ? "Referência escolhida: " + line.chosenReference :
        isStoreSalesLot(line) ? salesLotNote : "Cores e variações conforme a composição original da embalagem."}</small> : null}
      {line.warning && <em>{line.warning}</em>}
      {line.referencePath && <Link href={line.referencePath} onClick={close}>Escolher referência</Link>}
    </div>
    {!editing && <div className={styles.actions}>
      <button type="button" onClick={() => move(rows, true)}><Clock3 size={15} aria-hidden />Guardar para depois</button>
      <button type="button" className="remove-button" onClick={() => move(rows, false)} aria-label={"Remover " + line.name}>
        <Trash2 size={15} aria-hidden />Remover</button>
      <CartInquiry lines={[line]} single />
    </div>}
    <div className={styles.bottom}>
      {adjusted ? <button type="button" className="button secondary cart-line-adjust" onClick={() => {
        const cart = readCart();
        if (cart.some(item => item.slug === line.slug && item.quantity === line.requestedQuantity)) {
          writeCart(cart.map(item => item.slug === line.slug ? { ...item, quantity: adjusted } : item));
        }
      }}>Ajustar para {adjusted} un.</button> : !issue ? <CartQuantity line={line} /> : null}
      {line.lineTotalCents > 0 && <strong>{money(line.lineTotalCents)}</strong>}
    </div>
  </article>;
});

type Props = {
  cart: CartLine[];
  summary: CartSummary | null;
  refresh: () => void;
  suggestions?: CompletionPlan[];
  close?: () => void;
};
type PlanAction = (plan: CompletionPlan, before: CartLine[], customerId?: string) => void;
export function CartEditor(props: Props) {
  const scope = useShopScope();
  // Login replaces the scoped editor, including its saved rows and undo state.
  // Send the confirmed offer to the current editor after that transition.
  const confirm = useRef<PlanAction | null>(null);
  return <Editor key={scope} {...props} scope={scope} confirm={confirm} />;
}

function Editor({ cart, summary, refresh, close, scope, confirm, suggestions }: Props & {
  scope: string | null;
  confirm: RefObject<PlanAction | null>;
}) {
  const storageKey = scope ? "rg:later:v1:" + scope : "";
  const raw = useSyncExternalStore(subscribe, () => readLater(storageKey), noLines);
  const later = useMemo(() => parseLater(raw), [raw]);
  const saved = useCartReview(later, 0, true);
  const [selection, select] = useState<Set<string> | null>(null);
  const [expanded, expand] = useState(false);
  const [notice, setNotice] = useState<{ text: string; undo?: CartEdit[]; error?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef<AbortController | null>(null);
  const alert = useRef<HTMLDivElement>(null);
  const held = useRef<HTMLDetailsElement>(null);
  useEffect(() => () => { inFlight.current?.abort(); inFlight.current = null; }, []);
  useEffect(() => { if (notice) alert.current?.focus(); }, [notice]);
  const toggle = useCallback((slug: string) => select(previous => {
    const next = new Set(previous);
    if (next.has(slug)) next.delete(slug);
    else next.add(slug);
    return next;
  }), []);

  const apply = useCallback((basket: Basket, changes: CartEdit[], text: string, undo = false) => {
    const next = applyEdits(basket, changes, undo);
    if (!next || !changes.length) {
      setNotice({ text: "A quantidade mudou ou passou do limite. Confira os itens.", error: true });
      return false;
    }
    if (!saveChanges(storageKey, basket, next)) {
      setNotice({ text: "Não foi possível salvar a alteração. Confira o pedido e tente novamente.", error: true });
      return false;
    }
    if (next.later.length && changes.some(change => change.before.later !== change.after.later)) {
      let stored = false;
      try { stored = localStorage.getItem(storageKey) === JSON.stringify(next.later); } catch { /* Session only. */ }
      if (!stored) text += " Disponíveis apenas nesta sessão.";
    }
    setNotice({ text, undo: undo ? undefined : changes });
    select(null);
    if (held.current) held.current.open = true;
    return true;
  }, [storageKey]);
  const move = useCallback((rows: CartLine[], save: boolean) => {
    const basket = { cart: readCart(), later: parseLater(readLater(storageKey)) };
    if (rows.some(row => !basket.cart.some(item => item.slug === row.slug && item.quantity === row.quantity))) {
      setNotice({ text: "O pedido mudou. Confira os itens.", error: true });
      return;
    }
    const changes = rows.map(row => edit(basket, { slug: row.slug, cart: -row.quantity, later: save ? row.quantity : 0 }));
    apply(basket, changes, save ? "Itens guardados para depois." : "Itens removidos do pedido.");
  }, [apply, storageKey]);

  async function addChecked(changes: CartEdit[], plan?: CompletionPlan) {
    if (inFlight.current) return;
    const basket = { cart, later };
    const next = applyEdits(basket, changes);
    if (!next) {
      setNotice({ text: "Confira os limites de quantidade.", error: true });
      return;
    }
    const controller = new AbortController();
    inFlight.current = controller;
    setBusy(true);
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const fresh = await reviewCart(next.cart, controller.signal);
      if (inFlight.current !== controller) return;
      const quotes = [...(summary?.lines ?? []), ...(plan?.items ?? saved.summary?.lines.filter(
        line => changes.some(change => change.before.slug === line.slug)) ?? [])];
      if (!matchesQuote(next.cart, fresh, quotes) || (plan && (!fresh.minimumReached ||
        fresh.subtotalCents !== (summary?.subtotalCents ?? 0) + plan.amount))) {
        setNotice({ text: "O preço, a embalagem ou a disponibilidade mudou. Confira os itens antes de adicionar.", error: true });
        refresh();
        saved.refresh();
        return;
      }
      if (apply(basket, changes, plan ? "Sugestão adicionada ao pedido." : "Produto de volta ao pedido.")) {
        trackShoppingStage("cart_add");
      }
    } catch {
      if (inFlight.current === controller) setNotice({ text: "Não foi possível conferir os itens. Tente adicionar de novo.", error: true });
    } finally {
      clearTimeout(timer);
      if (inFlight.current === controller) {
        inFlight.current = null;
        setBusy(false);
      }
    }
  }

  useImperativeHandle(confirm, () => (plan, before, customerId) => {
    if (customerId && scope !== "customer:" + customerId) return;
    if (JSON.stringify(cart) !== JSON.stringify(before)) {
      setNotice({ text: "O pedido mudou. Confira as sugestões atualizadas.", error: true });
      return;
    }
    void addChecked(plan.items.map(item => edit({ cart, later }, {
      slug: item.slug, cart: item.packs * item.packagePieces, later: 0
    })), plan);
  });

  const lines = summary?.lines ?? [];
  const picked = cart.filter(line => selection?.has(line.slug));
  const collapse = !!close && lines.length > 3 && !selection && lines.every(line => line.available && line.packageValid);
  const plans = useMemo(() => suggestions ?? (summary ? completionPlans(summary) : []), [summary, suggestions]);
  const valid = lines.filter(line => line.available && line.packageValid);
  const packs = valid.reduce((n, line) => n + line.packageCount, 0);
  const units = valid.reduce((n, line) => n + line.quantity, 0);
  return <div className={styles.editor}>
    {notice && <div ref={alert} tabIndex={-1} className={styles.notice}>
      <span role={notice.error ? "alert" : "status"}>{notice.text}</span>
      {notice.undo && <button type="button" onClick={() =>
        apply({ cart, later }, notice.undo!, "Alteração desfeita.", true)}>Desfazer</button>}
      <button type="button" aria-label="Fechar aviso" onClick={() => setNotice(null)}>×</button>
    </div>}
    {lines.length > 0 && <>
      <div className={styles.bar}>
        <span aria-live="polite"><b>{lines.length} {lines.length === 1 ? "SKU" : "SKUs"}</b> · {packs} emb. · {units} un.</span>
        <button type="button" aria-pressed={!!selection} onClick={() => select(selection ? null : new Set())}>
          {selection ? "Cancelar" : "Selecionar"}
        </button>
      </div>
      {selection && <div className={styles.batch} role="group" aria-label="Ações em lote">
        <button type="button" role="checkbox" aria-checked={picked.length === lines.length || (picked.length ? "mixed" : false)}
          onClick={() => select(picked.length === lines.length ? new Set() : new Set(lines.map(line => line.slug)))}>
          Todos ({picked.length}/{lines.length})
        </button>
        <button type="button" disabled={!picked.length} onClick={() => move(picked, true)}>Guardar</button>
        <button type="button" disabled={!picked.length} onClick={() => move(picked, false)}>Remover</button>
        <small>A seleção serve só para guardar ou remover. O pedido inclui todos os itens do carrinho.</small>
      </div>}
      {(collapse && !expanded ? lines.slice(0, 3) : lines).map(line =>
        <CartRow key={line.slug} line={line} drawer={!!close} selected={!!selection?.has(line.slug)}
          editing={!!selection} toggle={toggle} move={move} close={close} />)}
      {collapse && <button className={styles.more} type="button" aria-expanded={expanded} onClick={() => expand(!expanded)}>
        {expanded ? "Mostrar menos" : "Ver mais " + (lines.length - 3) + (lines.length === 4 ? " produto" : " produtos")}
      </button>}
      <button type="button" className={styles.more} onClick={() => {
        const current = readCart();
        close?.();
        const save = () => window.dispatchEvent(new CustomEvent("rg:save-list", { detail: { lines: current } }));
        if (close) requestAnimationFrame(save);
        else save();
      }}><ListPlus size={17} aria-hidden />Salvar pedido como lista</button>
    </>}
    {later.length > 0 && <details open ref={held} className={styles.saved}>
      <summary>Guardados para depois ({later.length})</summary>
      <small>Estes itens ficam fora do total do pedido.</small>
      {saved.loading && <p role="status">Conferindo os itens guardados…</p>}
      {saved.error && <button type="button" onClick={saved.refresh}>Tentar carregar novamente</button>}
      {saved.summary?.lines.map(line => {
        const ok = line.available && line.packageValid;
        const delta = { slug: line.slug, cart: 0, later: -line.requestedQuantity };
        return <article key={line.slug} className={styles.savedRow}>
          <Link className={styles.product} href={"/produto/" + line.slug} onClick={close}>
            {line.image && <OptimizedProductImage src={line.image} alt={line.name} width={52} height={52} sizes="52px" />}
            <span><b>{line.name}</b>
              {ok ? <small>{line.packageCount} × {money(line.packagePriceCents!)} · {cartContentsLabel(line.slug, line.quantity, line.packagePieces)}</small>
                : <small>{line.warning}</small>}
            </span>
          </Link>
          <div className={styles.actions}>
            <button type="button" disabled={!ok || busy || saved.loading || (!!cart.length && !summary?.packageReady)} onClick={() =>
              addChecked([edit({ cart, later }, { ...delta, cart: line.requestedQuantity })])}>
              {ok ? "Voltar ao pedido" : "Indisponível"}
            </button>
            <button type="button" aria-label={"Remover " + line.name + " dos guardados"} onClick={() =>
              apply({ cart, later }, [edit({ cart, later }, delta)], "Produto removido dos guardados.")}>Remover</button>
          </div>
        </article>;
      })}
    </details>}
    {!!plans.length && <CartPlanPicker plans={plans} busy={busy} close={close} subtotal={summary!.subtotalCents}
      add={(plan, customerId) => {
        const submit = () => confirm.current?.(plan, cart, customerId);
        // Login resumes in a passive effect. Let Strict Mode finish replaying
        // the new editor's cleanup before starting its price check.
        if (customerId) queueMicrotask(submit);
        else submit();
      }} />}
    {busy && <span role="status">Conferindo preços, embalagens e disponibilidade…</span>}
  </div>;
}
