"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { ArrowRight, Package, Search, Truck, X } from "lucide-react";
import { CheckoutClient, ProposalCheckoutRecovery } from "@/components/CheckoutClient";
import { money } from "@/lib/money";
import { isProposalToken, type ProposalView } from "@/lib/proposal-core";
import styles from "./ProposalReview.module.css";

type Options = {
  support: string;
  trustSignals: string[];
  allowCreditCard: boolean;
  jtEnabled: boolean;
  unavailable: boolean;
};

function subscribe(notify: () => void) {
  window.addEventListener("hashchange", notify);
  return () => window.removeEventListener("hashchange", notify);
}

export function ProposalReview(options: Options) {
  // Only the browser receives the fragment. Never put the link in server logs, analytics or support messages.
  const token = useSyncExternalStore(subscribe, () => location.hash.slice(1), () => null);
  if (token === null) return <p className={styles.notice} role="status">Carregando sua seleção…</p>;
  return <Review key={token} token={token} {...options} />;
}

function normalize(text: string) {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

function Review({ token, support, unavailable, ...options }: Options & { token: string }) {
  const [view, setView] = useState<ProposalView | "missing" | "error" | null>(null);
  const [search, setSearch] = useState("");
  const [checkout, setCheckout] = useState(false);
  const valid = isProposalToken(token);
  useEffect(() => {
    if (!valid) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/proposta", {
          method: "POST", body: JSON.stringify({ token }), headers: { "Content-Type": "application/json" },
          cache: "no-store", signal: controller.signal
        });
        const result = response.ok ? await response.json() : response.status === 404 ? "missing" : "error";
        if (!controller.signal.aborted) setView(result);
      } catch {
        if (!controller.signal.aborted) setView("error");
      }
    }
    void load();
    return () => controller.abort();
  }, [token, valid]);

  function toggleCheckout() {
    setCheckout(value => !value);
    window.scrollTo(0, 0);
  }

  if (!valid || view === "missing" || view === "error") {
    const retry = view === "error";
    const fallback = (
      <section className={styles.notice}>
        <h1>{retry ? "Não foi possível abrir seu pedido" : "Este link não está disponível"}</h1>
        <p>{retry ? "Confira sua conexão e tente novamente." : "O link pode estar incompleto, vencido ou já ter sido usado. Fale com a equipe para conferir seu pedido."}</p>
        {retry && <button type="button" onClick={() => location.reload()}>Tentar novamente</button>}
        <a href={support} rel="noreferrer">Falar com a RosaGiro</a>
      </section>
    );
    return valid && !retry
      ? <ProposalCheckoutRecovery {...options} testPayments={false} token={token} fallback={fallback} />
      : fallback;
  }
  if (!view) return <p role="status" className={styles.notice}>Carregando sua seleção…</p>;
  const { summary, enabled, expiresAt } = view;
  const { lines, subtotalCents } = summary;
  const expires = new Date(expiresAt).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short"
  });
  if (checkout && !unavailable) {
    return <>
      {!enabled && <div className={styles.banner}>Prévia para conferência · O pagamento ainda não foi liberado.</div>}
      <CheckoutClient {...options} previewOnly={!enabled} testPayments={false} proposal={{ token, summary, onBack: toggleCheckout }} />
    </>;
  }
  const term = normalize(search);
  const visible = term ? lines.filter(l => normalize([l.name, l.brandName, l.productCode].join(" ")).includes(term)) : lines;
  const quantity = lines.reduce((sum, line) => sum + line.quantity, 0);
  const action = (
    <button className={styles.action} type="button" disabled={unavailable} onClick={toggleCheckout}>
      {enabled ? "Continuar para entrega" : "Conferir entrega"} <ArrowRight size={18} />
    </button>
  );
  return (
    <div className={styles.page}>
      <div className={styles.intro}>
        <div>
          <div className={styles.kicker}>ATENDIMENTO ROSAGIRO</div>
          <h1>Confira seu pedido</h1>
          <p>{lines.length} {lines.length === 1 ? "produto" : "produtos"} <span>·</span> {quantity} {quantity === 1 ? "unidade" : "unidades"}</p>
        </div>
        {!enabled && <span className={styles.badge}>Só conferência</span>}
      </div>
      <div className={styles.grid}>
        <section aria-label="Produtos selecionados" className={styles.products}>
          {lines.length > 5 && <div className={styles.search}>
            <Search size={18} aria-hidden="true" />
            <input type="search" aria-label="Buscar na lista" placeholder="Buscar por produto, marca ou código"
              value={search} onChange={event => setSearch(event.target.value)} />
            {search && <button type="button" aria-label="Limpar busca" onClick={() => setSearch("")}><X size={19} /></button>}
          </div>}
          {term && <p className={styles.matches} role="status">{visible.length} de {lines.length} produtos · A busca não altera o total.</p>}
          <div className={styles.labels} aria-hidden="true"><span>Produto</span><span>Quantidade</span><span>Subtotal</span></div>
          <ul>
            {visible.map(line => (
              <li key={line.slug}>
                <div className={styles.photo}>
                  {line.image ? <img src={line.image} alt="" width={74} height={76} loading="lazy" referrerPolicy="no-referrer" /> : <Package size={23} />}
                </div>
                <div className={styles.info}>
                  <small>{line.brandName} <span>·</span> {line.productCode}</small>
                  <h2>{line.name}</h2>
                </div>
                <div className={styles.count}>
                  <strong>{line.quantity} un.</strong>
                  <small>{line.packagePieces > 1
                    ? <>{line.packageCount} × {line.packagePieces} un. · {money(line.packagePriceCents)} por emb.</>
                    : <>{money(line.packagePriceCents)} por un.</>}</small>
                </div>
                <strong className={styles.amount}>{money(line.lineTotalCents)}</strong>
              </li>
            ))}
          </ul>
          {!visible.length && <button type="button" className={styles.reset} onClick={() => setSearch("")}>Mostrar todos os produtos</button>}
        </section>
        <aside className={styles.summary}>
          <h2>Resumo do pedido</h2>
          <div className={styles.total}><span>Produtos</span><strong>{money(subtotalCents)}</strong></div>
          <div className={styles.shipping}><Truck size={19}/><span>{options.jtEnabled ? "Frete calculado na próxima etapa." : "O frete é combinado à parte."}</span></div>
          {unavailable ? <p role="alert">Entrega indisponível no momento. Fale com a nossa equipe.</p> : action}
          {!enabled && <p>Você pode conferir os itens e a entrega. O pagamento ainda não foi liberado.</p>}
          <div className={styles.until}>Válido até {expires} (Brasília)</div>
          <a href={support} target="_blank" rel="noopener noreferrer">Pedir um ajuste pelo WhatsApp</a>
        </aside>
      </div>
      {!unavailable && <div className={styles.mobile}>
        <div><small>Produtos · sem frete</small><strong>{money(subtotalCents)}</strong></div>
        {action}
      </div>}
    </div>
  );
}
