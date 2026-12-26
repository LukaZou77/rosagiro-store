"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { OptimizedProductImage } from "@/components/OptimizedProductImage";
import { ProductShare, CopyFeedback, useCopyText } from "@/components/ProductShare";
import { Bell, Check, FolderHeart, ListPlus, Minus, Plus, RotateCcw, Share2, Trash2, X } from "lucide-react";
import { closeStoreDialog, trapStoreDialogFocus } from "@/components/storeDialog";
import { useCustomerSession } from "@/components/CustomerSession";
import { readCart, writeCart, useCart, notifyQuickPurchaseOpen } from "@/components/CartCount";
import { reviewCart, useCartReview } from "@/components/CartReview";
import { cartScope, subscribeReminder } from "@/components/CartReminder";
import { holdMerge, matchesMergeOwner, pendingMergeSnapshot, pendingRows } from "./pending-cart-merge";
import { trackProductEvent } from "@/components/ProductAnalyticsTracker";
import { trackShoppingStage } from "./shopping-journey-client";
import { money } from "./money";
import type { CartSummary } from "./cart-summary";
import { MAX_WHOLESALE_LINE_QUANTITY, MAX_WHOLESALE_ORDER_TOTAL_CENTS } from "./wholesale-order";
import { assess, combineCart, mergeRows, pickProduct, remember, sameProduct, validPacks, watchCandidate, type CartItem, type Watch, type Product, type Plan, type Item, type Quote, type Saved } from "./shopping-library";
import { getOrders, getQuotes, library, listen, localOnly, requestData, update, url, type Screen } from "./shopping-library-client";
import s from "@/components/ShoppingLibrary.module.css";

const tabs = [
  ["plans", "Listas", FolderHeart], ["orders", "Pedidos", RotateCcw], ["watches", "Avisos", Bell]
] as const;
type ReviewScreen = Extract<Screen, { kind: "review" }>;
type Props = {
  scope: string; initial: Screen; opener: HTMLElement | null; ready: Watch[]; checking: boolean; failed: boolean;
  close: () => void; refresh: () => void; resume: (scope: string, view: Screen) => void;
};
type PanelScreen = Screen | { kind: "pick"; key: string };
type Go = (screen: PanelScreen) => void;
const hint = "O aviso aparece só neste navegador, ao visitar o site com este perfil. Não enviamos mensagens. A disponibilidade pode mudar.";
const retry = "Não foi possível conferir os dados. Verifique a conexão e tente de novo.";

function Remote<T>({ load, children }: { load: (signal: AbortSignal) => Promise<T>; children: (data: T) => ReactNode }) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState(false);
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    const ctrl = new AbortController();
    load(ctrl.signal).then(result => {
      if (!ctrl.signal.aborted) setData(result);
    }).catch(() => {
      if (!ctrl.signal.aborted) setError(true);
    });
    return () => ctrl.abort();
  }, [load, nonce]);
  if (error) return <p role="alert">{retry} <button onClick={() => { setError(false); setNonce(n => n + 1); }}>Tentar novamente</button></p>;
  if (!data) return <p role="status">Consultando… <progress /></p>;
  return children(data);
}

function ItemName({ item }: { item: Item }) {
  return <a className={s.name} href={url(item)}>{item.name || item.slug}{item.code && <small>{item.code}</small>}</a>;
}

function Photo({ photo }: { photo?: string }) {
  return photo ? <OptimizedProductImage src={photo} width={64} height={64} sizes="64px" alt="" className={s.photo}/> : null;
}

function Amount({ row, text, set, pieces, max = Math.floor(MAX_WHOLESALE_LINE_QUANTITY / Math.max(1, pieces)) }: {
  row: Item; text: string; set: (text: string) => void; pieces: number; max?: number;
}) {
  const before = useRef(text);
  const valid = validPacks(text, pieces) && Number(text) <= max;
  const step = (delta: number) => {
    const value = /^\d+$/.test(text) ? Number(text) + delta : Number(before.current);
    set(String(Math.min(max, Math.max(1, value || 1))));
  };
  return <div className={s.amount}>
    <button type="button" aria-label={"Diminuir embalagens de " + row.name} disabled={Number(text) <= 1}
      onClick={() => step(-1)}><Minus size={15}/></button>
    <input aria-invalid={!valid} aria-label={"Embalagens de " + row.name} inputMode="numeric" value={text}
      role="spinbutton" aria-valuemin={1} aria-valuemax={max} aria-valuenow={valid ? Number(text) : undefined}
      autoComplete="off" enterKeyHint="done"
      onFocus={event => { before.current = text; event.currentTarget.select(); }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        const { key, currentTarget } = event;
        if (!["ArrowUp", "ArrowDown", "Escape", "Enter"].includes(key)) return;
        event.preventDefault();
        event.stopPropagation();
        if (key === "ArrowUp" || key === "ArrowDown") step(key === "ArrowUp" ? 1 : -1);
        else if (key === "Enter" && !valid) currentTarget.select();
        else {
          if (key === "Escape") set(before.current);
          currentTarget.blur();
        }
      }}
      onChange={event => set(event.target.value)}/>
    <button type="button" aria-label={"Aumentar embalagens de " + row.name} disabled={Number(text) >= max}
      onClick={() => step(1)}><Plus size={15}/></button>
  </div>;
}

function LineTotal({ cents, quantity }: { cents: number; quantity: number }) {
  return <div className={s.lineTotal}>
    <strong>{money(cents)}</strong>
    <small>{quantity} {quantity === 1 ? "unidade" : "unidades"}</small>
  </div>;
}

function ItemMenu({ item, go, watching }: { item: Product; go: Go; watching: boolean }) {
  const { feedback, copy } = useCopyText();
  const link = new URL(url(item), location.origin).href;
  return <>
    <ItemName item={item}/>
    <div className={s.actions}>
      <button className={s.primary} onClick={() => go({ kind: "save", item })}><ListPlus size={17}/>Salvar em lista</button>
      {(!item.available && !item.family || watching) && <button onClick={() => go({ kind: "watch", item })}><Bell size={17}/>{watching ? "Aviso ativo" : "Avise-me quando disponível"}</button>}
      <button onClick={() => go({ kind: "share", item, fromMenu: true })}><Share2 size={17}/>Compartilhar</button>
      <button onClick={() => copy(link, "Link copiado.")}>Copiar link</button>
      {item.code && <button onClick={() => copy(item.code, "Código copiado.")}>Copiar código</button>}
    </div>
    <CopyFeedback feedback={feedback}/>
  </>;
}

function NameForm({ scope, rows, rename, single, done }: { scope: string; rows: Saved[]; rename?: Plan; single?: boolean; done: (key: string) => void }) {
  const plans = library(scope).plans;
  const [target, setTarget] = useState("");
  const [name, setName] = useState(rename?.name ?? "");
  const [error, setError] = useState("");
  const dest = plans.find(plan => plan.key === target);
  const item = single ? rows[0] : null;
  const previous = item && dest?.rows.find(row => row.slug === item.slug);
  const [draft, setDraft] = useState<string>();
  const text = draft ?? String(previous?.packs ?? 1);
  const invalid = !!item && !validPacks(text, item.pieces);
  return <form className={s.form} onSubmit={event => {
    event.preventDefault();
    if (invalid) return;
    const clean = dest?.name || name.trim().replace(/\s+/g, " ");
    if (!clean) return setError("Digite um nome para a lista.");
    const key = rename?.key || dest?.key || crypto.randomUUID();
    if (plans.some(plan => plan.key !== key && !plan.name.localeCompare(clean, "pt-BR", { sensitivity: "base" }))) return setError("Já existe uma lista com esse nome.");
    // Keep the saved comparison point for review when editing an existing quantity.
    const additions = item ? [{ ...(previous ?? item), packs: Number(text) }] : rows;
    const next = { key, name: clean, rows: rename?.rows || mergeRows(dest?.rows || [], additions) };
    update(scope, { plans: [next, ...plans.filter(plan => plan.key !== key)] });
    done(key);
  }}>
    {rows.length > 0 && plans.length > 0 && !rename && <label>Salvar em
      <select value={target} onChange={event => { setTarget(event.target.value); setDraft(undefined); setError(""); }}>
        <option value="">Criar nova lista</option>
        {plans.map(plan => <option key={plan.key} value={plan.key}>{plan.name}</option>)}
      </select>
    </label>}
    {!dest && <label>Nome da lista<input required maxLength={48} placeholder="Ex.: Reposição semanal" value={name} onChange={event => setName(event.target.value)}/></label>}
    {item && <>
      {previous && <p role="status">Esta lista já tem {previous.packs} {previous.packs === 1 ? "embalagem" : "embalagens"}. Se mudar a quantidade, ela substituirá a anterior.</p>}
      <span>Embalagens</span>
      <Amount row={item} pieces={item.pieces} text={text} set={setDraft}/>
      {invalid && <small role="alert">Use um número inteiro de embalagens maior que zero, dentro do limite.</small>}
    </>}
    {!item && dest && dest.rows.some(row => rows.some(next => row.slug === next.slug)) && <p>Vamos atualizar a quantidade dos itens repetidos e manter os demais.</p>}
    {error && <p role="alert">{error}</p>}
    <button className={s.primary} disabled={invalid}>{rename ? "Salvar nome" : rows.length ? "Salvar na lista" : "Criar lista"}</button>
  </form>;
}

type Matches = { products: Quote[]; next: number | null };

function PickerResults({ query, plan, busy, add }: {
  query: string; plan: Plan; busy: string; add: (item: Quote) => void;
}) {
  const [offset, setOffset] = useState(0);
  const load = useCallback(async (signal: AbortSignal) => {
    if (query) await new Promise<void>(resolve => window.setTimeout(resolve, 250));
    signal.throwIfAborted();
    return requestData<Matches>({ action: "search", query, offset }, signal);
  }, [query, offset]);
  return <Remote key={offset} load={load}>{({ products, next }) => <>
    {!products.length && <p role="status">Nenhum produto encontrado.</p>}
    {products.map(item => {
      const saved = plan.rows.some(row => row.slug === item.slug);
      return <button type="button" key={item.slug} className={s.option}
        aria-label={(saved ? "Na lista, " : item.reason ? item.reason + " " : "Adicionar ") + item.name}
        disabled={!!busy || saved || !!item.reason} onClick={() => add(item)}>
        <Photo photo={item.photo}/>
        <span>
          <small>{[item.brand, item.code].filter(Boolean).join(" · ")}</small>
          {item.name}
          <small>{item.reason || money(item.price) + " / " + item.pieces + " un."}</small>
        </span>
        {saved ? <Check size={18}/> : !item.reason && (busy === item.slug ? "…" : <Plus size={18}/>)}
      </button>;
    })}
    {(offset > 0 || next !== null) && <div className={s.actions}>
      {offset > 0 && <button onClick={() => setOffset(Math.max(0, offset - 12))}>Anterior</button>}
      {next !== null && <button onClick={() => setOffset(next)}>Próxima</button>}
    </div>}
  </>}</Remote>;
}

function Picker({ scope, plan, done }: { scope: string; plan: Plan; done: () => void }) {
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [revision, refresh] = useState(0);
  const pending = useRef<AbortController | null>(null);
  const term = query.trim();
  useLayoutEffect(() => () => pending.current?.abort(), []);
  async function add(item: Quote) {
    if (pending.current) return;
    const ctrl = new AbortController();
    pending.current = ctrl;
    setBusy(item.slug);
    setMessage("Conferindo disponibilidade…");
    try {
      const [fresh] = await getQuotes([item], ctrl.signal);
      if (ctrl.signal.aborted) return;
      const picked = pickProduct(item, fresh);
      if (!picked) {
        setMessage("O produto mudou. Confira os dados atualizados antes de adicionar.");
        refresh(n => n + 1);
        return;
      }
      const { plans } = library(scope);
      const target = plans.find(p => p.key === plan.key);
      if (!target) return;
      if (target.rows.some(row => row.slug === item.slug)) return setMessage("Este produto já está na lista.");
      update(scope, { plans: plans.map(p => p === target ? { ...p, rows: [...p.rows, picked] } : p) });
      setMessage("Adicionado à lista · " + (picked.code || picked.name));
    } catch {
      if (!ctrl.signal.aborted) setMessage(retry);
    } finally {
      if (!ctrl.signal.aborted) {
        pending.current = null;
        setBusy("");
      }
    }
  }
  return <div className={s.picker}>
    <label>Buscar no catálogo
      <input type="search" maxLength={120} autoComplete="off" placeholder="Produto, marca ou código"
        value={query} aria-controls="rg-list-options" onChange={event => { setQuery(event.target.value); setMessage(""); }}/>
    </label>
    <small role="status">{message || plan.name + " · " + plan.rows.length + (plan.rows.length === 1 ? " item" : " itens")}</small>
    <div className={s.options} id="rg-list-options" key={term}>
      {term && (term.length < 2 || !/[\p{L}\p{N}]/u.test(term)) ? <p>Digite pelo menos duas letras ou números.</p>
        : <PickerResults key={revision} query={term} plan={plan} busy={busy} add={add}/>}
    </div>
    <button className={s.primary} disabled={!!busy} onClick={done}>Concluir</button>
  </div>;
}

function PlanView({ scope, plan, go }: { scope: string; plan: Plan; go: Go }) {
  const [editing, setEditing] = useState<"rename" | "delete" | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const saveRows = (rows: Saved[]) => update(scope, { plans: library(scope).plans.map(p => p.key === plan.key ? { ...p, rows } : p) });
  const invalid = plan.rows.some(row => !validPacks(draft[row.slug] ?? String(row.packs), row.pieces));
  // Never replace the saved comparison prices with refreshed quotes. Fetch once per set of slugs.
  const slugs = JSON.stringify(plan.rows.map(({ slug }) => ({ slug })));
  const [revision, refresh] = useState(0);
  const [result, setResult] = useState<{ slugs: string; quotes?: Quote[] }>();
  const quotes = result?.slugs === slugs ? result.quotes : undefined;
  useEffect(() => {
    if (slugs === "[]") return;
    const ctrl = new AbortController();
    getQuotes(JSON.parse(slugs), ctrl.signal).then(quotes => {
      if (!ctrl.signal.aborted) setResult({ slugs, quotes });
    }).catch(() => {
      if (!ctrl.signal.aborted) setResult({ slugs });
    });
    return () => ctrl.abort();
  }, [slugs, revision]);
  if (editing) return <div className={s.stack}>
    {editing === "rename" ? <NameForm scope={scope} rows={[]} rename={plan} done={() => setEditing(null)}/> : <>
      <strong>Excluir “{plan.name}”?</strong>
      <button onClick={() => update(scope, { plans: library(scope).plans.filter(p => p.key !== plan.key) })}>Confirmar exclusão</button>
    </>}
    <button onClick={() => setEditing(null)}>Cancelar</button>
  </div>;
  const lines = plan.rows.map(row => {
    const text = draft[row.slug] ?? String(row.packs);
    const live = quotes?.find(q => q.slug === row.slug);
    return { row, text, live, ...assess(row, live, 0, text) };
  });
  const available = lines.filter(line => !line.reason && !line.error);
  return <>
    <div className={s.actions}>
      <button onClick={() => setEditing("rename")}>Renomear</button>
      <button onClick={() => setEditing("delete")}><Trash2 size={16}/>Excluir lista</button>
    </div>
    {!plan.rows.length && <p>Busque um produto para começar sua lista.</p>}
    {lines.map(({ row, text, live, price, pieces, reason, error, changed, cents, quantity, limit }) =>
      <div className={s.productRow} key={row.slug}>
        <div className={s.choice}>
          <Photo photo={sameProduct(row, live) ? live?.photo : undefined}/>
          <div>
            <ItemName item={row}/>
            {quotes && (reason ? <small>{reason}</small> : <>
              {changed && <small className={s.warning}>Ao salvar · {row.price ? money(row.price) : "Sob consulta"} / {row.pieces} un.</small>}
              <small>{money(price)} por embalagem de {pieces} un.</small>
            </>)}
          </div>
          <button aria-label={"Remover " + row.name} onClick={() => {
            const next = { ...draft };
            delete next[row.slug];
            setDraft(next);
            saveRows(plan.rows.filter(r => r.slug !== row.slug));
          }}><Trash2 size={16}/></button>
        </div>
        <div className={s.adjust}>
          <Amount row={row} text={text} pieces={row.pieces} max={!reason ? limit : undefined} set={value => {
            const next = { ...draft };
            if (!validPacks(value, row.pieces)) next[row.slug] = value;
            else {
              delete next[row.slug];
              saveRows(plan.rows.map(r => r.slug === row.slug ? { ...r, packs: Number(value) } : r));
            }
            setDraft(next);
          }}/>
          {!reason && !error && <LineTotal cents={cents} quantity={quantity}/>}
        </div>
        {!validPacks(text, row.pieces) ? <small role="alert">Quantidade inválida. Mantivemos {row.packs} embalagem(ns).</small>
          : !reason && error && <small role="alert">{error}</small>}
      </div>)}
    {!!plan.rows.length && !invalid && (quotes ? <div aria-live="polite">
      <strong>Subtotal dos itens disponíveis · {money(available.reduce((sum, check) => sum + check.cents, 0))}</strong>
      {available.length < plan.rows.length && <small>Itens indisponíveis ou acima do limite ficaram fora do subtotal.</small>}
      {available.some(check => check.changed) && <small className={s.warning}>Preço ou embalagem alterados. Confira os valores atuais na revisão.</small>}
    </div> : result?.slugs === slugs ? <p role="alert">{retry} <button onClick={() => { setResult(undefined); refresh(n => n + 1); }}>Tentar novamente</button></p>
      : <p role="status">Consultando… <progress /></p>)}
    <div className={s.actions}>
      <button onClick={() => go({ kind: "pick", key: plan.key })}><Plus size={16}/>Adicionar produtos</button>
      <button disabled={!plan.rows.length || invalid} className={s.primary}
        onClick={() => go({ kind: "review", rows: plan.rows, name: plan.name })}>Revisar e adicionar</button>
    </div>
  </>;
}

function Plans({ scope, active, choose, go }: { scope: string; active: string; choose: (key: string) => void; go: Go }) {
  const [create, setCreate] = useState(false);
  const plans = library(scope).plans;
  const plan = plans.find(p => p.key === active) || plans[0];
  return <>
    <div className={s.actions}>
      {plan ? <button onClick={() => setCreate(!create)}><Plus size={16}/>{create ? "Cancelar" : "Nova lista"}</button> : <strong>Nova lista</strong>}
      {plan && <select aria-label="Suas listas" value={plan.key} onChange={e => { choose(e.target.value); setCreate(false); }}>
        {plans.map(p => <option key={p.key} value={p.key}>{p.name} ({p.rows.length})</option>)}
      </select>}
    </div>
    {create || !plan ? <NameForm scope={scope} rows={[]} done={key => { setCreate(false); choose(key); }}/>
      : <PlanView key={plan.key} plan={plan} scope={scope} go={go}/>}
  </>;
}

function ExpiredOrder() {
  return <p role="alert">Acesso ao pedido expirado. <a href="/acompanhar-pedido">Abra o pedido pelo acompanhamento.</a></p>;
}

function OrderAccess({ until, children }: { until: number; children: ReactNode }) {
  const [expired, setExpired] = useState(() => until <= Date.now());
  useEffect(() => {
    let timer: number;
    function check() {
      window.clearTimeout(timer);
      const remaining = until - Date.now();
      // Grants can outlast the maximum browser timeout (about 24.8 days).
      if (remaining > 0) timer = window.setTimeout(check, Math.min(remaining, 2147483647));
      else setExpired(true);
    }
    check();
    window.addEventListener("pageshow", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pageshow", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [until]);
  return expired ? <ExpiredOrder/> : children;
}

function Orders({ scope, go, resume }: { scope: string; go: Go; resume: Props["resume"] }) {
  const { requireCustomerSession } = useCustomerSession();
  const load = useCallback((signal: AbortSignal) => getOrders(scope, signal), [scope]);
  return <>
    <p>Mostramos os pedidos pagos deste perfil com acesso válido neste navegador.</p>
    {scope === "guest" ? <button onClick={event => requireCustomerSession({
      intent: "manual", trigger: event.currentTarget,
      onSuccess: customer => resume("customer:" + customer.id, { kind: "tab", tab: "orders" })
    })}>Identificar meu perfil</button> :
      <Remote load={load}>{orders => orders.length ? orders.map(order => <OrderAccess key={order.key} until={order.validUntil}>
        <div className={s.row}>
          <div><strong>{order.name}</strong><small>{new Date(order.date).toLocaleDateString("pt-BR")} · Produtos {money(order.cents)}</small></div>
          <div className={s.actions}>
            <a href={"/pedido/" + encodeURIComponent(order.key)}>Ver detalhes</a>
            <button className={s.primary} onClick={() => go({ kind: "review", rows: [], name: order.name, order: order.key })}>Comprar novamente</button>
          </div>
        </div>
      </OrderAccess>) : <p>Nenhum pedido disponível. Para liberar o acesso, abra o pedido pelo acompanhamento.</p>}</Remote>}
    <a href="/acompanhar-pedido">Acompanhar ou recuperar pedido</a>
  </>;
}

function Save({ scope, screen, done }: { scope: string; screen: Screen; done: (key: string) => void }) {
  const item = screen.kind === "save" ? screen.item : null;
  const lines = screen.kind === "cart" ? screen.lines : null;
  const options = item?.references;
  const [reference, setReference] = useState(() =>
    options?.find(option => option.key === item?.slug + location.hash)?.key ?? "");
  const choice = options?.find(option => option.key === reference);
  const slug = choice?.key || item?.slug;
  const load = useCallback((signal: AbortSignal) => getQuotes(lines || (slug ? [{ slug }] : []), signal), [lines, slug]);
  if (item?.family && !options?.length) return <>
    <ItemName item={item}/>
    {options ? <p>Nenhuma referência disponível para salvar no momento.</p>
      : <a href={url(item) + "#referencias"}>Escolha a referência na página do produto</a>}
  </>;
  function form(quotes: Quote[]) {
    if (item && quotes[0]?.requiresReference) return <a href={url(item) + "#referencias"}>Escolha a referência na página do produto</a>;
    if (item && (quotes[0]?.slug !== slug || (choice && quotes[0]?.sku !== choice.sku))) {
      return <p role="alert">Referência indisponível. Confira o produto no catálogo.</p>;
    }
    const rows = quotes.map<Saved>(q => {
      const line = lines?.find(row => row.slug === q.slug);
      return {
        slug: q.slug, price: q.price, pieces: q.pieces, id: q.id, sku: q.sku, name: q.name || item?.name || q.slug,
        code: choice?.code || item?.code || q.code || "", packs: line ? line.quantity / q.pieces : 1
      };
    });
    const ok = rows.length > 0 && rows.length === (lines?.length ?? 1) && !quotes.some(q => q.requiresReference) &&
      rows.every(row => row.id && (item || (row.pieces && validPacks(String(row.packs), row.pieces))));
    return <>
      {item && rows[0] && <ItemName item={rows[0]}/>}
      {lines && <p>{lines.length} produto(s) do carrinho</p>}
      {ok ? <NameForm rows={rows} scope={scope} single={!!item} done={done}/> :
        <p role="alert">Confira os produtos e as quantidades antes de salvar.</p>}
    </>;
  }
  return <>
    {!!options?.length && <label className={s.stack}>Referência
      <select value={reference} onChange={event => setReference(event.target.value)}>
        <option value="">Escolha a referência</option>
        {options.map(option => <option key={option.key} value={option.key}>{option.code} · {option.label}</option>)}
      </select>
    </label>}
    {(!item?.family || choice) && <Remote key={slug} load={load}>{form}</Remote>}
  </>;
}

function useWatchChanges(scope: string) {
  const [cancelled, setCancelled] = useState<Watch>();
  const [error, setError] = useState("");
  function change(row: Watch, remove = false) {
    const watches = library(scope).watches;
    const existing = watches.find(w => w.slug === row.slug);
    if (remove ? existing !== row : !!existing) {
      setError("Os avisos mudaram. Confira a lista em Minhas compras.");
      return false;
    }
    const next = remove ? watches.filter(w => w !== row) : remember(watches, row);
    if (!update(scope, { watches: next }, true)) {
      setError("Não foi possível salvar a alteração. Libere o armazenamento no navegador e tente de novo.");
      return false;
    }
    setCancelled(remove ? row : undefined);
    setError("");
    return true;
  }
  return { cancelled, change, error, setError };
}

function ReviewWatch({ scope, row, live, busy }: { scope: string; row: Watch; live: Quote; busy: boolean }) {
  const { cancelled, change, error, setError } = useWatchChanges(scope);
  const pending = useRef<AbortController | null>(null);
  const [checking, setChecking] = useState(false);
  useLayoutEffect(() => () => pending.current?.abort(), []);
  const existing = library(scope).watches.find(w => w.slug === row.slug);
  if (existing && !sameProduct(existing, live)) return <small>Confira o aviso desta referência em Minhas compras.</small>;
  async function toggle() {
    if (pending.current) return;
    if (existing) return change(existing, true);
    if (cancelled) return change(cancelled);
    const ctrl = new AbortController();
    pending.current = ctrl;
    setChecking(true);
    setError("");
    try {
      const [fresh] = await getQuotes([row], ctrl.signal);
      if (ctrl.signal.aborted) return;
      const candidate = watchCandidate(row, fresh);
      if (candidate) change(candidate);
      else setError("A disponibilidade mudou. Confira o produto antes de continuar.");
    } catch {
      if (!ctrl.signal.aborted) setError(retry);
    } finally {
      pending.current = null;
      if (!ctrl.signal.aborted) setChecking(false);
    }
  }
  return <div className={s.watchLine}>
    <button type="button" onClick={toggle} disabled={busy || checking}>
      {cancelled && !existing ? <RotateCcw size={16}/> : <Bell size={16}/>}
      {checking ? "Conferindo…" : existing ? "Aviso ativo · Cancelar" : cancelled ? "Desfazer" :
        !live.price || !live.pieces ? "Avise-me quando puder comprar pelo site" : "Avise-me quando chegar"}
    </button>
    <small role="status">{existing ? "Aviso ativo em Minhas compras → Avisos." : cancelled ? "Aviso cancelado." :
      "Aviso só neste navegador e neste perfil, ao visitar o site."}</small>
    {error && <small role="alert">{error}</small>}
  </div>;
}

function WatchForm({ scope, item, finish }: { scope: string; item: Item; finish: (row: Watch, remove?: boolean) => void }) {
  const load = useCallback((signal: AbortSignal) => getQuotes([item], signal), [item]);
  const existing = library(scope).watches.find(row => row.slug === item.slug);
  return <>
    <ItemName item={item}/><p>{hint}</p>
    {existing ? <button onClick={() => finish(existing, true)}>Cancelar aviso</button> :
      <Remote load={load}>{([q]) => {
        if (q?.id && q.slug === item.slug && !q.requiresReference && !q.reason) {
          return <a href={url(item)}>Já disponível para compra · Ver produto</a>;
        }
        const candidate = q && watchCandidate({ ...item, id: q.id, sku: q.sku }, q);
        return candidate ? <button className={s.primary} onClick={() => finish(candidate)}>
          <Bell size={16}/>Avisar quando der para comprar pelo site
        </button> : <p>Produto indisponível para avisos.</p>;
      }}</Remote>}
  </>;
}

function reviewTerms(summary: CartSummary) {
  return JSON.stringify([
    summary.subtotalCents, summary.totalCents, summary.minimumOrderCents, summary.minimumReached,
    summary.packageReady, summary.orderLimitNotice,
    summary.lines.map(line => [line.slug, line.quantity, line.packagePieces, line.packagePriceCents,
      line.available, line.packageValid, line.lineTotalCents])
  ]);
}

function ReviewTotals({ summary, previous, restoring }: { summary: CartSummary; previous?: CartSummary; restoring: boolean }) {
  const { subtotalCents, minimumOrderCents, minimumReached, remainingToMinimumCents } = summary;
  const validSubtotal = Number.isSafeInteger(subtotalCents) && subtotalCents >= 0;
  const validMinimum = validSubtotal && Number.isSafeInteger(minimumOrderCents) && minimumOrderCents > 0 &&
    remainingToMinimumCents === Math.max(0, minimumOrderCents - subtotalCents) &&
    minimumReached === (subtotalCents >= minimumOrderCents);
  return <>
    {validSubtotal && previous && Number.isSafeInteger(previous.subtotalCents) && previous.subtotalCents >= 0 && previous.subtotalCents !== subtotalCents &&
      <small className={s.warning}>Subtotal anterior · {money(previous.subtotalCents)}</small>}
    {validSubtotal && <p>Subtotal do carrinho após adicionar · {money(subtotalCents)}</p>}
    {validMinimum ? <>
      <div className={`minimum-order-meter ${s.minimumMeter}`} data-reached={minimumReached}
        role="progressbar" aria-label="Progresso do pedido mínimo" aria-valuemin={0}
        aria-valuemax={minimumOrderCents} aria-valuenow={Math.min(subtotalCents, minimumOrderCents)}
        aria-valuetext={money(subtotalCents) + " de " + money(minimumOrderCents)}>
        <span style={{ width: Math.min(100, subtotalCents / minimumOrderCents * 100) + "%" }}/>
      </div>
      <small>{minimumReached ? (restoring ? "Com a confirmação, o pedido atinge o mínimo." : "Pedido mínimo atingido.") :
        (restoring ? "Após confirmar, ainda faltarão " : "Faltam ") + money(remainingToMinimumCents) + " para o pedido mínimo de " + money(minimumOrderCents) + "."}</small>
    </> : <small className={s.warning}>Não foi possível conferir o pedido mínimo.</small>}
    {summary.orderLimitNotice ? <small role="alert">{summary.orderLimitNotice}</small> :
      !summary.packageReady && <small className={s.warning}>Confira o carrinho. O subtotal inclui apenas embalagens completas disponíveis.</small>}
  </>;
}

function useReviewLines(key: string) {
  return useMemo(() => JSON.parse(key) as CartItem[], [key]);
}

function Review({ scope, initial, quotes, close, resume }: {
  scope: string; initial: ReviewScreen; quotes: Quote[]; close: Props["close"]; resume: Props["resume"];
}) {
  const { requireCustomerSession } = useCustomerSession();
  const cart = useCart();
  const [current, setCurrent] = useState(quotes);
  const [held, setHeld] = useState(initial.pendingMerge);
  const [resumed] = useState(() => pendingRows(initial.pendingMerge ?? null, scope, JSON.stringify(cart)) ?? []);
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(resumed.map(row => [row.slug, row.input ?? String(row.packs)])));
  const [excluded, setExcluded] = useState<string[]>(() => resumed.filter(row => row.excluded).map(row => row.slug));
  function updateSelection(inputs: Record<string, string>, skipped: string[]) {
    setValues(inputs);
    setExcluded(skipped);
    if (!held || pendingMergeSnapshot() !== held || !initial.restoreCart) return;
    const owner = cartScope();
    if (!matchesMergeOwner(scope, owner) || initial.restoreCart !== JSON.stringify(readCart())) return;
    setHeld(holdMerge(scope, initial.restoreCart, initial.rows.map(row => ({
      ...row, input: inputs[row.slug], excluded: skipped.includes(row.slug)
    })), owner === scope));
  }
  const [accepted, setAccepted] = useState("");
  const [expired, setExpired] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => pending.current?.abort(), []);
  const entries = initial.rows.map(row => {
    const live = current.find(q => q.slug === row.slug);
    const source = initial.restoreCart && !row.id ? quotes.find(q => q.slug === row.slug) : null;
    const original = source ? { ...row, id: source.id, sku: source.sku } : row;
    const text = values[row.slug] ?? String(row.packs);
    const existing = cart.find(line => line.slug === row.slug)?.quantity || 0;
    const check = assess(original, live, existing, text);
    const selected = !check.reason && !excluded.includes(row.slug);
    return { original, live, text, existing, selected, ...check };
  });
  const selected = entries.filter(entry => entry.selected);
  const total = selected.reduce((sum, entry) => sum + entry.cents, 0);
  const [previous, setPrevious] = useState<CartSummary>();
  const restoring = initial.restoreCart !== undefined;
  const pendingMerge = useSyncExternalStore(subscribeReminder, pendingMergeSnapshot, () => null);
  const stale = (restoring && initial.restoreCart !== JSON.stringify(cart)) ||
    (held && held !== pendingMerge);
  const valid = !stale && selected.length > 0 && !selected.some(entry => entry.error) && total <= MAX_WHOLESALE_ORDER_TOTAL_CENTS;
  const additions = selected.map(entry => ({ slug: entry.original.slug, quantity: entry.quantity }));
  const next = useReviewLines(JSON.stringify(valid ? combineCart(cart, additions) : []));
  const review = useCartReview(next, 0, true, "preview");
  const preview = review.loading ? null : review.summary;
  const changed = !!previous || selected.some(entry => entry.changed);
  const fingerprint = JSON.stringify([cart, selected.map(entry => [entry.original.slug, entry.quantity, entry.price, entry.pieces]),
    preview && reviewTerms(preview)]);
  const canSubmit = valid && !!preview && !preview.orderLimitNotice && (!changed || fingerprint === accepted);
  async function submit(trigger: HTMLElement) {
    if (pending.current || !canSubmit || !preview) return;
    const rows = selected.map(entry => ({ ...entry.original, packs: Number(entry.text) }));
    if (!requireCustomerSession({ intent: "add_to_cart", trigger, onSuccess: (customer, stored) => {
      const owner = "customer:" + customer.id;
      const pendingMerge = scope === "guest" && initial.restoreCart && initial.restoreCart === JSON.stringify(readCart())
        ? holdMerge(owner, initial.restoreCart, rows, stored) : undefined;
      resume(owner, { ...initial, rows, pendingMerge });
    } })) return;
    const ctrl = new AbortController();
    pending.current = ctrl;
    setBusy(true);
    setError("");
    let applied = false;
    try {
      const [fresh, summary] = await Promise.all([
        getQuotes(initial.rows, ctrl.signal),
        reviewCart(next, ctrl.signal)
      ]);
      if (ctrl.signal.aborted) return;
      if (initial.order) {
        // A slow quote must not leave a previously checked grant valid at commit.
        const orders = await getOrders(scope, ctrl.signal, initial.order);
        if (ctrl.signal.aborted) return;
        if (!orders.some(order => order.key === initial.order)) {
          setExpired(true);
          return;
        }
      }
      if (JSON.stringify(readCart()) !== JSON.stringify(cart) ||
        (held && (held !== pendingMergeSnapshot() || !matchesMergeOwner(scope, cartScope())))) {
        setError("Seu carrinho mudou. Revise as quantidades.");
        setAccepted("");
        return;
      }
      // Recheck the whole merged order, including existing items outside the list.
      if (reviewTerms(summary) !== reviewTerms(preview) || selected.some(entry => {
        const live = fresh.find(q => q.slug === entry.original.slug);
        const line = summary.lines.find(line => line.slug === entry.original.slug);
        return !live || live.reason || live.id !== entry.original.id || live.sku !== entry.original.sku ||
          live.pieces !== entry.pieces || live.price !== entry.price || live.limit < entry.existing + entry.quantity ||
          !line?.available || !line.packageValid || line.quantity !== entry.existing + entry.quantity ||
          line.packagePriceCents !== entry.price || line.packagePieces !== entry.pieces;
      })) {
        setPrevious(preview);
        setCurrent(fresh);
        review.refresh();
        setAccepted("");
        setError("O preço, a embalagem ou a disponibilidade mudou. Confira antes de adicionar.");
        return;
      }
      writeCart(next);
      applied = true;
      close();
      notifyQuickPurchaseOpen();
      trackShoppingStage("cart_add");
      for (const entry of selected) trackProductEvent({
        type: "ADD_TO_CART", slug: entry.original.slug.split("#")[0], skuId: entry.original.sku, quantity: entry.quantity
      });
    } catch {
      if (!ctrl.signal.aborted && !applied) setError(retry);
    } finally {
      if (!ctrl.signal.aborted && !applied) {
        pending.current = null;
        setBusy(false);
      }
    }
  }
  if (expired) return <ExpiredOrder/>;
  return <>
    {initial.pendingMerge && !stale ? <div className={s.pendingMerge} role="status">
      <strong>Identificação concluída</strong>
      <span>Os itens abaixo ainda não foram adicionados. Confira as quantidades e confirme para incluí-los.</span>
    </div> : <>
      <strong>{initial.name}</strong>
      <p>{restoring && scope === "guest" ? "Confira as quantidades. Depois de se identificar, confirme a inclusão dos itens." : "Escolha as embalagens a acrescentar ao carrinho."}</p>
    </>}
    {entries.map(({ original: row, text, existing, changed, selected, reason, error, price, pieces, limit, live, cents, quantity }) =>
      <div className={s.productRow} key={row.slug}>
        <div className={s.choice}>
          <input type="checkbox" disabled={busy || !!reason} checked={selected} aria-label={"Selecionar " + row.name}
            onChange={() => updateSelection(values, selected ? [...excluded, row.slug] : excluded.filter(slug => slug !== row.slug))}/>
          <Photo photo={sameProduct(row, live) ? live?.photo : undefined}/>
          <div>
            <ItemName item={row}/>
            {reason ? <small>{reason}</small> : <>
              {changed && <small className={s.warning}>Antes · {row.price ? money(row.price) : "Preço sob consulta"}{row.pieces ? " / " + row.pieces + " un." : ""}</small>}
              <strong>{changed && "Agora · "}{money(price)} / {pieces} un.</strong>
              {live?.limit !== MAX_WHOLESALE_LINE_QUANTITY && <small>Até mais {limit} {limit === 1 ? "embalagem" : "embalagens"}</small>}
            </>}
          </div>
        </div>
        {live && watchCandidate(row, live) && <ReviewWatch scope={scope} row={row} live={live} busy={busy}/>}
        {selected && <>
          <div className={s.adjust}>
            {!busy && <Amount row={row} text={text} pieces={pieces} max={limit} set={value => updateSelection({ ...values, [row.slug]: value }, excluded)}/>}
            {!error && <LineTotal cents={cents} quantity={quantity}/>}
          </div>
          {error ? <small role="alert">{error}</small> : <small className={s.merge}>
            {restoring ? `Agora no carrinho: ${existing} un. · Após confirmar: ${existing + quantity} un.` :
              `No carrinho · ${existing / pieces} + ${Number(text)} = ${(existing + quantity) / pieces} ${existing + quantity === pieces ? "embalagem" : "embalagens"} · ${existing + quantity} un.`}
          </small>}
        </>}
      </div>)}
    {!selected.length && <p role="status">{entries.some(entry => !entry.reason)
      ? "Selecione um produto disponível." : "Nenhum produto disponível para adicionar."}</p>}
    {valid && <div aria-live="polite">
      <strong>A acrescentar · {additions.reduce((sum, line) => sum + line.quantity, 0)} un. · {money(total)}</strong>
      {preview ? <ReviewTotals summary={preview} previous={previous} restoring={restoring}/> : review.error
        ? <p role="alert">{retry} <button onClick={review.refresh}>Tentar novamente</button></p>
        : <p role="status">Consultando… <progress /></p>}
    </div>}
    {valid && changed && <label className={s.choice}><input type="checkbox" disabled={busy || !preview} checked={accepted === fingerprint}
      onChange={event => setAccepted(event.target.checked ? fingerprint : "")}/>Confirmo os novos preços e as embalagens indicadas.</label>}
    {error && <p role="alert">{error}</p>}
    {stale && <p role="alert">Seu carrinho mudou. Feche e abra a revisão novamente para conferir a diferença.</p>}
    {total > MAX_WHOLESALE_ORDER_TOTAL_CENTS && <p role="alert">O total ultrapassa o limite do pedido.</p>}
    <button className={s.primary} disabled={busy || !canSubmit}
      onClick={event => submit(event.currentTarget)}>{busy ? "Conferindo…" :
        restoring && scope === "guest" ? "Continuar para confirmar" :
        (initial.pendingMerge ? "Confirmar e adicionar" : "Adicionar ao carrinho") + (valid ? " · " + money(total) : "")}</button>
  </>;
}

function ReviewLoader(props: Props & { screen: ReviewScreen }) {
  const { screen, scope } = props;
  const load = useCallback(async (signal: AbortSignal) => {
    if (!screen.order) return { initial: screen, quotes: await getQuotes(screen.rows, signal) };
    const orders = await getOrders(scope, signal, screen.order);
    const order = orders.find(item => item.key === screen.order);
    if (!order) return { initial: null };
    return {
      initial: { ...screen, rows: order.rows }, quotes: await getQuotes(order.rows, signal),
      validUntil: order.validUntil
    };
  }, [scope, screen]);
  return <Remote load={load}>{data => {
    if (!data.initial) return <ExpiredOrder/>;
    const review = <Review {...props} initial={data.initial} quotes={data.quotes}/>;
    return data.validUntil ? <OrderAccess until={data.validUntil}>{review}</OrderAccess> : review;
  }}</Remote>;
}

export default function LibraryPanel(props: Props) {
  const { scope, opener, close, ready, refresh, checking, failed } = props;
  const data = useSyncExternalStore(listen, () => library(scope));
  const [screen, setScreen] = useState<PanelScreen>(props.initial);
  const [active, choose] = useState("");
  const [feedback, setFeedback] = useState("");
  const watch = useWatchChanges(scope);
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const tab = screen.kind === "tab" ? screen.tab : null;
  const pickedPlan = screen.kind === "pick" && data.plans.find(plan => plan.key === screen.key);
  const go = (view: PanelScreen) => {
    if (view.kind === "pick") choose(view.key);
    setFeedback("");
    setScreen(view);
    if (view.kind === "tab" && view.tab === "watches") refresh();
  };
  const heading = screen.kind === "pick" ? "Adicionar produtos" : screen.kind === "review" ? "Revisar e adicionar" : screen.kind === "save" ? "Salvar em lista"
    : screen.kind === "cart" ? "Salvar carrinho em lista" : screen.kind === "watch" ? "Aviso de disponibilidade"
    : screen.kind === "share" ? "Compartilhar produto" : screen.kind === "item" ? "Opções do produto" : "Minhas compras";
  useLayoutEffect(() => {
    const node = dialog.current;
    if (node && !node.open) node.showModal();
    return () => closeStoreDialog(node, opener);
  }, [opener]);
  useLayoutEffect(() => {
    const search = screen.kind === "pick" && dialog.current?.querySelector<HTMLInputElement>('input[type="search"]');
    (search || title.current)?.focus({ preventScroll: true });
    dialog.current?.scrollTo(0, 0);
  }, [screen]);
  return <dialog className={s.dialog} data-share={screen.kind === "share" || undefined} ref={dialog} aria-labelledby="rg-library-heading" onKeyDown={trapStoreDialogFocus}
    onCancel={event => { event.preventDefault(); close(); }} onClick={event => { if (event.target === dialog.current) close(); }}>
    <div className={s.inner}>
      <div className={s.head}>
        <h2 ref={title} tabIndex={-1} id="rg-library-heading">{heading}</h2>
        <button onClick={close} aria-label="Fechar"><X size={20}/></button>
      </div>
      {tab ? <div className={s.tabs} role="group" aria-label="Minhas compras">
        {tabs.map(([key, label, Icon]) => <button key={key} aria-pressed={tab === key} onClick={() => go({ kind: "tab", tab: key })}>
          <Icon size={16}/>{label}{key === "watches" && ready.length ? " (" + ready.length + ")" : ""}
        </button>)}
      </div> : screen.kind === "share" ? screen.fromMenu &&
        <button className={s.back} onClick={() => go({ kind: "item", item: screen.item })}>Voltar às opções</button>
        : <button className={s.back} onClick={() => go({ kind: "tab", tab: screen.kind === "review" && screen.order ? "orders" : "plans" })}>Minhas compras</button>}
      {localOnly(scope) ? <p role="alert">Armazenamento indisponível. Alterações só nesta sessão.</p>
        : tab && tab !== "orders" && <small>Salvo neste navegador, neste perfil.</small>}
      {feedback && <p role="status"><Check size={16}/>{feedback}</p>}
      {(tab === "watches" || screen.kind === "watch") && watch.error && <p role="alert">{watch.error}</p>}
      {screen.kind === "pick" && (pickedPlan
        ? <Picker scope={scope} plan={pickedPlan} done={() => go({ kind: "tab", tab: "plans" })}/>
        : <p role="alert">Esta lista não está mais disponível.</p>)}
      {tab === "plans" && <Plans scope={scope} active={active} choose={choose} go={go}/>}
      {tab === "orders" && <Orders scope={scope} go={go} resume={props.resume}/>}
      {tab === "watches" && <>
        <p>{hint}</p>
        {watch.cancelled && !data.watches.some(row => row.slug === watch.cancelled?.slug) &&
          <div className={s.watchUndo} role="status">
            <span>Aviso cancelado. {watch.cancelled.name}</span>
            <button type="button" autoFocus onClick={() => {
              if (watch.cancelled && watch.change(watch.cancelled)) setFeedback("Aviso restaurado.");
            }}><RotateCcw size={16}/>Desfazer</button>
          </div>}
        {!data.watches.length ? <p>Nenhum aviso ativo.</p> : <>
          {failed && <p role="alert">{retry}</p>}
          <button disabled={checking} onClick={refresh}>{checking ? "Conferindo…" : "Atualizar disponibilidade"}</button>
          {data.watches.map(row => <div className={s.row} key={row.slug}>
            <div><ItemName item={row}/>{ready.includes(row) ?
              <a href={url(row)}>Disponível · Comprar pelo site</a> : <small>Aviso ativo</small>}</div>
            <button onClick={() => {
              setFeedback("");
              watch.change(row, true);
            }}>Cancelar aviso</button>
          </div>)}
        </>}
      </>}
      {screen.kind === "item" && <ItemMenu item={screen.item} go={go} watching={data.watches.some(row => row.slug === screen.item.slug)}/>}
      {screen.kind === "share" && <ProductShare item={screen.item}/>}
      {screen.kind === "watch" && <WatchForm scope={scope} item={screen.item} finish={(row, remove) => {
        if (watch.change(row, remove)) go({ kind: "tab", tab: "watches" });
      }}/>}
      {(screen.kind === "save" || screen.kind === "cart") && <Save scope={scope} screen={screen} done={key => {
        choose(key); go({ kind: "tab", tab: "plans" }); setFeedback("Lista salva.");
      }}/>}
      {screen.kind === "review" && <ReviewLoader {...props} screen={screen}/>}
    </div>
  </dialog>;
}
