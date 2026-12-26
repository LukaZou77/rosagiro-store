"use client";

import Link from "next/link";
import { ChevronRight, Clock3, ListPlus, Trash2 } from "lucide-react";
import { memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { completionPlans, type CompletionPlan } from "@/lib/cart-completion-plans";
import { matchesPackageAdjustment, packageAdjustment } from "@/lib/cart-package-adjustment";
import type { CartSummary, CartSummaryLine } from "@/lib/cart-summary";
import { money } from "@/lib/money";
import { trackShoppingStage } from "@/lib/shopping-journey-client";
import { cartContentsLabel, isKitDisplay, isStoreSalesLot, referenceQuantityUnit, salesLotNote } from "@/lib/store-sales-lot";
import { MAX_WHOLESALE_ORDER_TOTAL_CENTS, wholesaleOrderTotalLimitNotice } from "@/lib/wholesale-order";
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
  const lot = line.referenceUnit === "lote";
  const issue = !line.available || !line.packageValid;
  const rows = [{ slug: line.slug, quantity: line.requestedQuantity }];
  const image = line.image
    ? <OptimizedProductImage src={line.image} alt={line.name} width={drawer ? 72 : 80} height={drawer ? 86 : 96} sizes={drawer ? "72px" : "80px"} />
    : <div className="quick-line-placeholder" aria-hidden="true" />;
  const href = "/produto/" + line.slug;
  return <article className={(drawer ? "quick-line " : "cart-row ") + styles.row + (selected ? " " + styles.selected : "")}
    id={issue ? (drawer ? "quick-item-" : "cart-item-") + line.slug : undefined} tabIndex={issue ? -1 : undefined} aria-label={line.name}>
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
      {!issue && <CartQuantity line={line} />}
      {line.lineTotalCents > 0 && <strong>{money(line.lineTotalCents)}</strong>}
    </div>
  </article>;
});

function ReviewItems({ summary, drawer, disabled, move, adjust }: {
  summary: CartSummary;
  drawer: boolean;
  disabled: boolean;
  move: RowProps["move"];
  adjust: (line: CartSummaryLine) => void;
}) {
  const [pendingQuote, setPendingQuote] = useState<CartSummary | null>(null);
  const issues = summary.lines.filter(line => !line.available || !line.packageValid);
  if (!issues.length) return null;
  const confirming = pendingQuote === summary;
  const hasRemaining = issues.length < summary.lines.length;
  const title = issues.length === 1 ? "Revise 1 item" : `Revise ${issues.length} itens`;
  const panelId = drawer ? "quick-issues" : "cart-issues";
  return <section className={styles.review} id={panelId} tabIndex={-1} aria-labelledby={panelId + "-title"}>
    <h3 id={panelId + "-title"}>{title} para continuar</h3>
    <ul>
      {issues.map(line => {
        const adjustment = packageAdjustment(line);
        const exceedsLimit = adjustment && summary.subtotalCents + adjustment.totalCents > MAX_WHOLESALE_ORDER_TOTAL_CENTS;
        function quantityLabel(quantity: number) {
          const label = line.referenceUnit === "lote" ? `${quantity} ${referenceQuantityUnit(line.slug)}`
            : cartContentsLabel(line.slug, quantity, line.packagePieces);
          return quantity === 1 ? label.replace(/s$/, "") : label;
        }
        const target = (drawer ? "quick-item-" : "cart-item-") + line.slug;
        const descriptionId = panelId + "-offer-" + line.slug;
        return <li key={line.slug}>
          <button type="button" onClick={() => {
            const row = document.getElementById(target);
            row?.focus({ preventScroll: true });
            row?.scrollIntoView({ block: "center" });
          }}>
            <span><b>{line.name}</b>
              <small>{line.warning || (adjustment ? "Ajuste a quantidade para a embalagem atual." : "Indisponível")}</small>
            </span>
            <ChevronRight aria-hidden size={18} />
          </button>
          {exceedsLimit ? <small className={styles.adjustment}>{wholesaleOrderTotalLimitNotice}</small> : adjustment && <div className={styles.adjustment}>
            <div id={descriptionId}>
              <div className={styles.adjustmentQuantity}>
                <span>No carrinho: {quantityLabel(line.requestedQuantity)}</span><span aria-hidden="true">→</span>
                <strong>Após ajuste: {quantityLabel(adjustment.quantity)}</strong>
              </div>
              <div>Total deste item após o ajuste: <strong>{money(adjustment.totalCents)}</strong></div>
            </div>
            <button type="button" disabled={disabled} aria-describedby={descriptionId} onClick={() => adjust(line)}>
              Confirmar ajuste para {quantityLabel(adjustment.quantity)}
            </button>
          </div>}
        </li>;
      })}
    </ul>
    {confirming ? <>
      <p role="status">Guardar {issues.length === 1 ? "este item" : "estes itens"} para depois?{" "}
        {hasRemaining ? `Subtotal dos demais itens: ${money(summary.subtotalCents)}.` : "Seu carrinho ficará vazio."}</p>
      <div>
        <button type="button" disabled={disabled} onClick={() => {
          setPendingQuote(null);
          move(issues.map(line => ({ slug: line.slug, quantity: line.requestedQuantity })), true);
        }}>Confirmar e guardar</button>
        <button type="button" onClick={() => setPendingQuote(null)}>Cancelar</button>
      </div>
    </> : <div>
      <button type="button" disabled={disabled} onClick={() => setPendingQuote(summary)}>
        <Clock3 size={16} aria-hidden />Guardar {issues.length === 1 ? "este item" : "estes itens"} para depois
      </button>
    </div>}
  </section>;
}

type Props = {
  cart: CartLine[];
  summary: CartSummary | null;
  loading: boolean;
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

function Editor({ cart, summary, loading, refresh, close, scope, confirm, suggestions }: Props & {
  scope: string | null;
  confirm: RefObject<PlanAction | null>;
}) {
  const storageKey = scope ? "rg:later:v1:" + scope : "";
  const raw = useSyncExternalStore(subscribe, () => readLater(storageKey), noLines);
  const later = useMemo(() => parseLater(raw), [raw]);
  const saved = useCartReview(later, 0, true, "preview");
  const [selection, select] = useState<Set<string> | null>(null);
  const [expanded, expand] = useState(false);
  const [notice, setNotice] = useState<{ text: string; undo?: CartEdit[]; error?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef<AbortController | null>(null);
  const alert = useRef<HTMLDivElement>(null);
  const held = useRef<HTMLDetailsElement>(null);
  useLayoutEffect(() => () => { inFlight.current?.abort(); inFlight.current = null; }, []);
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

  async function withFreshCart(next: CartLine[], errorMessage: string, verified: (fresh: CartSummary) => void) {
    const controller = new AbortController();
    inFlight.current = controller;
    setBusy(true);
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const fresh = await reviewCart(next, controller.signal);
      if (inFlight.current !== controller) return;
      if (controller.signal.aborted) throw new Error(errorMessage);
      verified(fresh);
    } catch {
      if (inFlight.current === controller) setNotice({ text: errorMessage, error: true });
    } finally {
      clearTimeout(timer);
      if (inFlight.current === controller) {
        inFlight.current = null;
        setBusy(false);
      }
    }
  }

  async function adjust(line: CartSummaryLine) {
    if (!scope || inFlight.current) return;
    const proposal = packageAdjustment(line);
    const basket = { cart: readCart(), later: parseLater(readLater(storageKey)) };
    if (!proposal || JSON.stringify(basket.cart) !== JSON.stringify(cart) ||
        !basket.cart.some(item => item.slug === line.slug && item.quantity === line.requestedQuantity)) {
      setNotice({ text: "O pedido mudou. Confira a quantidade antes de ajustar.", error: true });
      return;
    }
    const changes = [edit(basket, { slug: line.slug, cart: proposal.quantity - line.requestedQuantity, later: 0 })];
    const next = applyEdits(basket, changes);
    if (!next) {
      setNotice({ text: "Confira os limites de quantidade.", error: true });
      return;
    }
    await withFreshCart(next.cart, "Não foi possível conferir o ajuste. Tente novamente.", fresh => {
      if (fresh.orderLimitNotice || fresh.subtotalCents > MAX_WHOLESALE_ORDER_TOTAL_CENTS) {
        setNotice({ text: wholesaleOrderTotalLimitNotice, error: true });
        refresh();
        return;
      }
      if (!matchesPackageAdjustment(line, fresh.lines.find(item => item.slug === line.slug))) {
        setNotice({ text: "O preço, a embalagem ou a disponibilidade mudou. Confira a nova quantidade e o valor antes de confirmar.", error: true });
        refresh();
        return;
      }
      apply(basket, changes, "Quantidade ajustada no carrinho.");
    });
  }

  async function addChecked(changes: CartEdit[], plan?: CompletionPlan) {
    if (inFlight.current) return;
    const basket = { cart, later };
    const next = applyEdits(basket, changes);
    if (!next) {
      setNotice({ text: "Confira os limites de quantidade.", error: true });
      return;
    }
    await withFreshCart(next.cart, "Não foi possível conferir os itens. Tente adicionar de novo.", fresh => {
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
    });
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
      {summary && !loading && <ReviewItems summary={summary} drawer={!!close} disabled={busy || !scope} move={move} adjust={adjust} />}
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
      {!close && <button type="button" className={styles.saveList} onClick={() =>
        window.dispatchEvent(new CustomEvent("rg:save-list", { detail: { lines: readCart() } }))
      }><ListPlus size={17} aria-hidden />Salvar pedido como lista</button>}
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
