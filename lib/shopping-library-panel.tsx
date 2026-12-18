"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { Bell, Check, Clock3, FolderHeart, Heart, ListPlus, Minus, Plus, RotateCcw, Share2, Trash2, X } from "lucide-react";
import { closeStoreDialog, trapStoreDialogFocus } from "@/components/storeDialog";
import { useCustomerSession } from "@/components/CustomerSession";
import { readCart, writeCart, useCart, notifyQuickPurchaseOpen } from "@/components/CartCount";
import { trackProductEvent } from "@/components/ProductAnalyticsTracker";
import { trackShoppingStage } from "./shopping-journey-client";
import { money } from "./money";
import type { CartSummary } from "./cart-summary";
import { MAX_WHOLESALE_LINE_QUANTITY, MAX_WHOLESALE_ORDER_TOTAL_CENTS } from "./wholesale-order";
import { assess, combineCart, mergeRows, remember, validPacks, type Watch, type Product, type Plan, type Item, type Quote, type Saved } from "./shopping-library";
import { getOrders, getQuotes, library, listen, localOnly, requestData, update, url, type Screen } from "./shopping-library-client";
import s from "@/components/ShoppingLibrary.module.css";

const tabs = [
  ["plans", "Listas", FolderHeart], ["orders", "Pedidos", RotateCcw], ["watches", "Avisos", Bell],
  ["favorites", "Favoritos", Heart], ["recent", "Vistos recentemente", Clock3]
] as const;
type ReviewScreen = Extract<Screen, { kind: "review" }>;
type Props = {
  scope: string; initial: Screen; opener: HTMLElement | null; ready: Watch[]; checking: boolean; failed: boolean;
  close: () => void; refresh: () => void; resume: (scope: string, view: Screen) => void;
};
type Go = (screen: Screen) => void;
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

function Amount({ row, text, set, pieces }: { row: Item; text: string; set: (text: string) => void; pieces: number }) {
  const valid = validPacks(text, pieces);
  return <div className={s.amount}>
    <button type="button" aria-label={"Diminuir embalagens de " + row.name} disabled={!valid || Number(text) <= 1}
      onClick={() => set(String(Number(text) - 1))}><Minus size={15}/></button>
    <input aria-invalid={!valid} aria-label={"Embalagens de " + row.name} inputMode="numeric" value={text}
      onChange={event => set(event.target.value)}/>
    <button type="button" aria-label={"Aumentar embalagens de " + row.name} disabled={!valid || !validPacks(String(Number(text) + 1), pieces)}
      onClick={() => set(String(Number(text) + 1))}><Plus size={15}/></button>
  </div>;
}

function ItemMenu({ item, go, watching }: { item: Product; go: Go; watching: boolean }) {
  const [message, setMessage] = useState("");
  const link = new URL(url(item), location.origin).href;
  async function copy(value: string) {
    try { await navigator.clipboard.writeText(value); setMessage("Copiado."); }
    catch { setMessage("Selecione o texto abaixo e copie."); }
  }
  return <>
    <ItemName item={item}/>
    <div className={s.actions}>
      <button className={s.primary} onClick={() => go({ kind: "save", item })}><ListPlus size={17}/>Salvar em lista</button>
      {(!item.available && !item.family || watching) && <button onClick={() => go({ kind: "watch", item })}><Bell size={17}/>{watching ? "Aviso ativo" : "Avise-me quando disponível"}</button>}
      <button onClick={async () => {
        if (!navigator.share) return copy(link);
        try { await navigator.share({ title: item.name, url: link }); }
        catch (error) { if (!(error instanceof Error && error.name === "AbortError")) await copy(link); }
      }}><Share2 size={17}/>Compartilhar</button>
      <button onClick={() => copy(link)}>Copiar link</button>
      {item.code && <button onClick={() => copy(item.code)}>Copiar código</button>}
    </div>
    <p role="status">{message}</p>
    {message.startsWith("Selecione") && <input aria-label="Link ou código" readOnly value={item.code ? item.code + " · " + link : link} onFocus={e => e.target.select()}/>}
  </>;
}

function NameForm({ scope, rows, rename, done }: { scope: string; rows: Saved[]; rename?: Plan; done: (key: string) => void }) {
  const plans = library(scope).plans;
  const [target, setTarget] = useState("");
  const [name, setName] = useState(rename?.name ?? "");
  const [error, setError] = useState("");
  const dest = plans.find(plan => plan.key === target);
  return <form className={s.form} onSubmit={event => {
    event.preventDefault();
    const clean = dest?.name || name.trim().replace(/\s+/g, " ");
    if (!clean) return setError("Digite um nome para a lista.");
    const key = rename?.key || dest?.key || crypto.randomUUID();
    if (plans.some(plan => plan.key !== key && !plan.name.localeCompare(clean, "pt-BR", { sensitivity: "base" }))) return setError("Já existe uma lista com esse nome.");
    const next = { key, name: clean, rows: rename?.rows || mergeRows(dest?.rows || [], rows) };
    update(scope, { plans: [next, ...plans.filter(plan => plan.key !== key)] });
    done(key);
  }}>
    {rows.length > 0 && plans.length > 0 && !rename && <label>Salvar em
      <select value={target} onChange={event => setTarget(event.target.value)}>
        <option value="">Criar nova lista</option>
        {plans.map(plan => <option key={plan.key} value={plan.key}>{plan.name}</option>)}
      </select>
    </label>}
    {!dest && <label>Nome da lista<input required maxLength={48} placeholder="Ex.: Reposição semanal" value={name} onChange={event => setName(event.target.value)}/></label>}
    {dest && dest.rows.some(row => rows.some(next => row.slug === next.slug)) && <p>Vamos atualizar a quantidade dos itens repetidos e manter os demais.</p>}
    {error && <p role="alert">{error}</p>}
    <button className={s.primary}>{rename ? "Salvar nome" : rows.length ? "Salvar na lista" : "Criar lista"}</button>
  </form>;
}

function PlanView({ scope, plan, go }: { scope: string; plan: Plan; go: Go }) {
  const [editing, setEditing] = useState<"rename" | "delete" | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const saveRows = (rows: Saved[]) => update(scope, { plans: library(scope).plans.map(p => p.key === plan.key ? { ...p, rows } : p) });
  const invalid = plan.rows.some(row => !validPacks(draft[row.slug] ?? String(row.packs), row.pieces));
  if (editing) return <div className={s.stack}>
    {editing === "rename" ? <NameForm scope={scope} rows={[]} rename={plan} done={() => setEditing(null)}/> : <>
      <strong>Excluir “{plan.name}”?</strong>
      <button onClick={() => update(scope, { plans: library(scope).plans.filter(p => p.key !== plan.key) })}>Confirmar exclusão</button>
    </>}
    <button onClick={() => setEditing(null)}>Cancelar</button>
  </div>;
  return <>
    <div className={s.actions}>
      <button onClick={() => setEditing("rename")}>Renomear</button>
      <button onClick={() => setEditing("delete")}><Trash2 size={16}/>Excluir lista</button>
    </div>
    {!plan.rows.length && <p>Use “Salvar em lista” no produto ou no carrinho para adicionar itens.</p>}
    {plan.rows.map(row => {
      const text = draft[row.slug] ?? String(row.packs);
      return <div className={s.row} key={row.slug}>
        <div><ItemName item={row}/>
          <small>{row.pieces ? row.pieces + " un. por embalagem" : "Embalagem sob consulta"}{row.price ? " · " + money(row.price) + " ao salvar" : ""}</small>
        </div>
        <div className={s.actions}>
          <Amount row={row} text={text} pieces={row.pieces} set={value => {
            setDraft({ ...draft, [row.slug]: value });
            if (validPacks(value, row.pieces)) saveRows(plan.rows.map(r => r.slug === row.slug ? { ...r, packs: Number(value) } : r));
          }}/>
          <button aria-label={"Remover " + row.name} onClick={() => saveRows(plan.rows.filter(r => r.slug !== row.slug))}><Trash2 size={16}/></button>
        </div>
        {!validPacks(text, row.pieces) && <small role="alert">Quantidade inválida. Mantivemos {row.packs} embalagem(ns).</small>}
      </div>;
    })}
    <div className={s.actions}>
      <Link href="/categoria/all">Adicionar produtos</Link>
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

function Orders({ scope, go, resume }: { scope: string; go: Go; resume: Props["resume"] }) {
  const { requireCustomerSession } = useCustomerSession();
  const load = useCallback((signal: AbortSignal) => getOrders(scope, signal), [scope]);
  return <>
    <p>Mostramos os pedidos pagos deste perfil com acesso válido neste navegador.</p>
    {scope === "guest" ? <button onClick={event => requireCustomerSession({
      intent: "manual", trigger: event.currentTarget,
      onSuccess: customer => resume("customer:" + customer.id, { kind: "tab", tab: "orders" })
    })}>Identificar meu perfil</button> :
      <Remote load={load}>{orders => orders.length ? orders.map(order => <div className={s.row} key={order.key}>
        <div><strong>{order.name}</strong><small>{new Date(order.date).toLocaleDateString("pt-BR")} · Produtos {money(order.cents)}</small></div>
        <div className={s.actions}>
          <a href={"/pedido/" + encodeURIComponent(order.key)}>Ver detalhes</a>
          <button className={s.primary} onClick={() => go({ kind: "review", rows: order.rows, name: order.name, order: order.key })}>Comprar novamente</button>
        </div>
      </div>) : <p>Nenhum pedido disponível. Para liberar o acesso, abra o pedido pelo acompanhamento.</p>}</Remote>}
    <a href="/acompanhar-pedido">Acompanhar ou recuperar pedido</a>
  </>;
}

function Save({ scope, screen, done }: { scope: string; screen: Screen; done: (key: string) => void }) {
  const [text, setText] = useState("1");
  const item = screen.kind === "save" ? screen.item : null;
  const lines = screen.kind === "cart" ? screen.lines : null;
  const load = useCallback((signal: AbortSignal) => getQuotes(lines || (item ? [item] : []), signal), [lines, item]);
  return <Remote load={load}>{quotes => {
    const rows = quotes.map<Saved>(q => {
      const line = lines?.find(row => row.slug === q.slug);
      return {
        slug: q.slug, price: q.price, pieces: q.pieces, id: q.id, sku: q.sku, name: q.name || item?.name || q.slug,
        code: item?.code || "", packs: line ? line.quantity / q.pieces : Number(text)
      };
    });
    const ok = rows.length && rows.length === (lines?.length ?? 1) &&
      rows.every(row => row.id && (item ? validPacks(text, row.pieces) : row.pieces && validPacks(String(row.packs), row.pieces)));
    return <>
      {item && <><ItemName item={item}/><span>Embalagens</span><Amount row={item} pieces={quotes[0]?.pieces || 0} text={text} set={setText}/></>}
      {lines && <p>{lines.length} produto(s) do carrinho</p>}
      {ok ? <NameForm rows={rows} scope={scope} done={done}/> :
        <p role="alert">{item && quotes[0]?.id ? "Use um número inteiro de embalagens maior que zero." : "Confira os produtos e as quantidades antes de salvar."}</p>}
    </>;
  }}</Remote>;
}

function WatchForm({ scope, item, go }: { scope: string; item: Item; go: Go }) {
  const [error, setError] = useState("");
  const load = useCallback((signal: AbortSignal) => getQuotes([item], signal), [item]);
  const watches = library(scope).watches;
  const existing = watches.find(row => row.slug === item.slug);
  const finish = (next: Watch[]) => {
    if (!update(scope, { watches: next }, true)) {
      setError("Não foi possível salvar a alteração. Libere o armazenamento no navegador e tente de novo.");
      return;
    }
    go({ kind: "tab", tab: "watches" });
  };
  return <>
    <ItemName item={item}/><p>{hint}</p>
    {existing ? <button onClick={() => finish(watches.filter(row => row !== existing))}>Cancelar aviso</button> :
      <Remote load={load}>{([q]) => !q?.id ? <p>Produto indisponível para avisos.</p> : !q.reason ?
        <a href={url(item)}>Já disponível para compra · Ver produto</a> :
        <button className={s.primary} onClick={() => finish(remember(watches, { ...item, id: q.id, sku: q.sku }))}>
          <Bell size={16}/>Avisar quando der para comprar pelo site
        </button>}</Remote>}
    {error && <p role="alert">{error}</p>}
  </>;
}

function Review({ scope, initial, quotes, close, resume }: {
  scope: string; initial: ReviewScreen; quotes: Quote[]; close: Props["close"]; resume: Props["resume"];
}) {
  const { requireCustomerSession } = useCustomerSession();
  const cart = useCart();
  const [current, setCurrent] = useState(quotes);
  const [values, setValues] = useState<Record<string, string>>({});
  const [excluded, setExcluded] = useState<string[]>([]);
  const [accepted, setAccepted] = useState("");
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
  const changed = selected.some(entry => entry.changed);
  const fingerprint = JSON.stringify(selected.map(entry => [entry.original.slug, entry.quantity, entry.price, entry.existing]));
  const stale = initial.restoreCart && initial.restoreCart !== JSON.stringify(cart);
  const valid = !stale && selected.length > 0 && !selected.some(entry => entry.error) && total <= MAX_WHOLESALE_ORDER_TOTAL_CENTS;
  async function submit(trigger: HTMLElement) {
    if (pending.current || !valid || (changed && fingerprint !== accepted)) return;
    const rows = selected.map(entry => ({ ...entry.original, packs: Number(entry.text) }));
    if (!requireCustomerSession({ intent: "add_to_cart", trigger, onSuccess: customer =>
      resume("customer:" + customer.id, { ...initial, rows }) })) return;
    const ctrl = new AbortController();
    pending.current = ctrl;
    setBusy(true);
    setError("");
    let applied = false;
    try {
      const next = combineCart(cart, selected.map(entry => ({ slug: entry.original.slug, quantity: entry.quantity })));
      const [fresh, summary, orders] = await Promise.all([
        getQuotes(initial.rows, ctrl.signal),
        requestData<CartSummary>({ items: next, summaryOnly: true }, ctrl.signal, "/api/cart/summary"),
        initial.order ? getOrders(scope, ctrl.signal) : Promise.resolve([])
      ]);
      if (ctrl.signal.aborted) return;
      if (initial.order && !orders.some(order => order.key === initial.order)) {
        setError("Acesso ao pedido expirado. Abra o pedido pelo acompanhamento.");
        return;
      }
      if (JSON.stringify(readCart()) !== JSON.stringify(cart)) {
        setError("Seu carrinho mudou. Revise as quantidades.");
        setAccepted("");
        return;
      }
      if (summary.orderLimitNotice) { setError(summary.orderLimitNotice); return; }
      if (selected.some(entry => {
        const live = fresh.find(q => q.slug === entry.original.slug);
        const line = summary.lines.find(line => line.slug === entry.original.slug);
        return !live || live.reason || live.id !== entry.original.id || live.sku !== entry.original.sku ||
          live.pieces !== entry.pieces || live.price !== entry.price || live.limit < entry.existing + entry.quantity ||
          !line?.available || !line.packageValid || line.quantity !== entry.existing + entry.quantity ||
          line.packagePriceCents !== entry.price || line.packagePieces !== entry.pieces;
      })) {
        setCurrent(fresh);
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
  return <>
    <strong>{initial.name}</strong>
    <p>Escolha as embalagens a acrescentar ao carrinho.</p>
    {entries.map(({ original: row, text, existing, changed, selected, reason, error, price, pieces, limit, live }) =>
      <div className={s.row} key={row.slug}>
        <div className={s.choice}>
          <input type="checkbox" disabled={busy || !!reason} checked={selected} aria-label={"Selecionar " + row.name}
            onChange={() => setExcluded(selected ? [...excluded, row.slug] : excluded.filter(slug => slug !== row.slug))}/>
          <div>
            <ItemName item={row}/>
            {reason ? <small>{reason}</small> : <>
              {changed && <small className={s.warning}>Antes · {row.price ? money(row.price) : "Preço sob consulta"}{row.pieces ? " / " + row.pieces + " un." : ""}</small>}
              <strong>{changed && "Agora · "}{money(price)} / {pieces} un.</strong>
              <small>No carrinho · {existing / pieces} {existing === pieces ? "embalagem" : "embalagens"}{live?.limit !== MAX_WHOLESALE_LINE_QUANTITY ? " · Até mais " + limit : ""}</small>
            </>}
          </div>
        </div>
        {!reason && selected && !busy && <Amount row={row} text={text} pieces={pieces} set={value => setValues({ ...values, [row.slug]: value })}/>}
        {selected && error && <small role="alert">{error}</small>}
      </div>)}
    {changed && <label className={s.choice}><input type="checkbox" disabled={busy} checked={accepted === fingerprint}
      onChange={event => setAccepted(event.target.checked ? fingerprint : "")}/>Confirmo os novos preços e as embalagens indicadas.</label>}
    {error && <p role="alert">{error}</p>}
    {stale && <p role="alert">Seu carrinho mudou. Feche e abra a revisão novamente para conferir a diferença.</p>}
    {total > MAX_WHOLESALE_ORDER_TOTAL_CENTS && <p role="alert">O total ultrapassa o limite do pedido.</p>}
    <button className={s.primary} disabled={busy || !valid || (changed && accepted !== fingerprint)}
      onClick={event => submit(event.currentTarget)}>{busy ? "Conferindo…" : "Adicionar ao carrinho" + (valid ? " · " + money(total) : "")}</button>
  </>;
}

function ReviewLoader(props: Props & { screen: ReviewScreen }) {
  const load = useCallback((signal: AbortSignal) => getQuotes(props.screen.rows, signal), [props.screen]);
  return <Remote load={load}>{quotes => <Review {...props} initial={props.screen} quotes={quotes}/>}</Remote>;
}

export default function LibraryPanel(props: Props) {
  const { scope, opener, close, ready, refresh, checking, failed } = props;
  const data = useSyncExternalStore(listen, () => library(scope));
  const [screen, setScreen] = useState(props.initial);
  const [active, choose] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const [feedback, setFeedback] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const tab = screen.kind === "tab" ? screen.tab : null;
  const rows = tab === "favorites" || tab === "recent" ? data[tab] : [];
  const go = (view: Screen) => {
    setConfirmClear(false);
    setFeedback("");
    setScreen(view);
    if (view.kind === "tab" && view.tab === "watches") refresh();
  };
  const heading = screen.kind === "review" ? "Revisar e adicionar" : screen.kind === "save" ? "Salvar em lista"
    : screen.kind === "cart" ? "Salvar carrinho em lista" : screen.kind === "watch" ? "Aviso de disponibilidade"
    : screen.kind === "item" ? "Opções do produto" : "Minhas compras";
  useLayoutEffect(() => {
    const node = dialog.current;
    if (node && !node.open) node.showModal();
    return () => closeStoreDialog(node, opener);
  }, [opener]);
  useLayoutEffect(() => {
    title.current?.focus({ preventScroll: true });
    dialog.current?.scrollTo(0, 0);
  }, [screen]);
  return <dialog className={s.dialog} ref={dialog} aria-labelledby="rg-library-heading" onKeyDown={trapStoreDialogFocus}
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
      </div> : <button className={s.back} onClick={() => go({ kind: "tab", tab: screen.kind === "review" && screen.order ? "orders" : "plans" })}>Minhas compras</button>}
      {localOnly(scope) ? <p role="alert">Armazenamento indisponível. Alterações só nesta sessão.</p>
        : tab && tab !== "orders" && <small>Salvo neste navegador, neste perfil.</small>}
      {feedback && <p role="status"><Check size={16}/>{feedback}</p>}
      {(tab === "favorites" || tab === "recent") && <>
        {!rows.length ? <p>{tab === "favorites" ? "Toque no coração do produto para salvar nos favoritos." : "Os produtos que você abrir aparecerão aqui."}</p> : <>
          <div className={s.actions}>
            {!confirmClear ? <button onClick={() => setConfirmClear(true)}>{tab === "favorites" ? "Limpar favoritos" : "Limpar histórico"}</button> :
              <><button onClick={() => { update(scope, { [tab]: [] }); setConfirmClear(false); }}>Confirmar limpeza</button>
                <button onClick={() => setConfirmClear(false)}>Cancelar</button></>}
          </div>
          {rows.map(item => <div className={s.row} key={item.slug}>
            <ItemName item={item}/>
            <div className={s.actions}>
              <button onClick={() => go({ kind: "save", item: { ...item, available: false } })}>Salvar em lista</button>
              <button aria-label={"Remover " + item.name} onClick={() => update(scope, { [tab]: rows.filter(row => row !== item) })}><Trash2 size={16}/></button>
            </div>
          </div>)}
        </>}
        <Link href="/categoria/all" onClick={close}>Ver catálogo</Link>
      </>}
      {tab === "plans" && <Plans scope={scope} active={active} choose={choose} go={go}/>}
      {tab === "orders" && <Orders scope={scope} go={go} resume={props.resume}/>}
      {tab === "watches" && <>
        <p>{hint}</p>
        {!data.watches.length ? <p>Nenhum aviso ativo.</p> : <>
          {failed && <p role="alert">{retry}</p>}
          <button disabled={checking} onClick={refresh}>{checking ? "Conferindo…" : "Atualizar disponibilidade"}</button>
          {data.watches.map(row => <div className={s.row} key={row.slug}>
            <div><ItemName item={row}/>{ready.includes(row) ?
              <a href={url(row)}>Disponível · Comprar pelo site</a> : <small>Aviso ativo</small>}</div>
            <button onClick={() => {
              if (!update(scope, { watches: data.watches.filter(w => w !== row) }, true)) setFeedback("Não foi possível cancelar. Verifique o armazenamento.");
              else setFeedback("Aviso cancelado.");
            }}>Cancelar aviso</button>
          </div>)}
        </>}
      </>}
      {screen.kind === "item" && <ItemMenu item={screen.item} go={go} watching={data.watches.some(row => row.slug === screen.item.slug)}/>}
      {screen.kind === "watch" && <WatchForm scope={scope} item={screen.item} go={go}/>}
      {(screen.kind === "save" || screen.kind === "cart") && <Save scope={scope} screen={screen} done={key => {
        choose(key); go({ kind: "tab", tab: "plans" }); setFeedback("Lista salva.");
      }}/>}
      {screen.kind === "review" && <ReviewLoader {...props} screen={screen}/>}
    </div>
  </dialog>;
}
