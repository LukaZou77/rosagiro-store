"use client";

import Link from "next/link";
import styles from "./CartEditor.module.css";
import { memo, useEffect, useRef } from "react";
import type { EarlyQuote } from "@/lib/early-cart";
import { readCart, useCart } from "./CartCount";
import { rememberCart } from "./CartReminder";
import { useShopScope } from "./ShopScope";
import { useChecking } from "./PendingAdditions";
import { CartEditor } from "./CartEditor";
import { CartInquiry } from "./CartInquiry";
import { useCartReview } from "./CartReview";
import { CartCompletionRecommendations } from "@/components/CartCompletionRecommendations";
import { CustomerCheckoutButton } from "@/components/CustomerSession";
import { StoreTrustSignals } from "@/components/StoreTrustSignals";
import { JtDelivery, JtDeliverySupport, useDeliveryCep, useJtRate } from "./JtDelivery";
import { DeliveryChoice, useDeliveryMode, chooseDelivery, deliveryName } from "./DeliveryChoice";
import { money } from "@/lib/money";
import { siteConfig } from "@/lib/site-config";

// CEP input and quote updates must not re-render every line of a large unchanged cart.
const StableEditor = memo(CartEditor);
const StableRecommendations = memo(CartCompletionRecommendations);
const StableInquiry = memo(CartInquiry);

export function CartClient({ trustSignals, jtEnabled = false }: { trustSignals: string[]; jtEnabled?: boolean }) {
  const cart = useCart();
  const firstQuoteRef = useRef<EarlyQuote | null>(null);
  const { summary, loading, error, refresh } = useCartReview(cart, 0, false, "cart", jtEnabled ? firstQuoteRef : undefined);
  const scope = useShopScope();
  const verified = loading ? null : summary;
  useEffect(() => {
    if (!scope) return;
    if (verified && JSON.stringify(readCart()) === JSON.stringify(cart)) rememberCart(scope, cart, verified);
    const persist = () => rememberCart(scope, readCart(), verified, true);
    window.addEventListener("pagehide", persist);
    return () => window.removeEventListener("pagehide", persist);
  }, [scope, cart, verified]);
  const lines = summary?.lines ?? [];
  const subtotal = verified?.subtotalCents ?? 0;
  const recommendations = summary?.recommendations || [];
  const minimumReached = verified?.minimumReached ?? false;
  const minimum = summary?.minimumOrderCents ?? siteConfig.wholesale.minimumOrderCents;
  const progress = minimum ? Math.min(100, Math.round(subtotal / minimum * 100)) : 100;
  const packageReady = summary?.packageReady ?? false;
  const hasValidLines = lines.some(line => line.available && line.packageValid);
  const issueCount = verified?.lines.filter(line => !line.available || !line.packageValid).length ?? 0;
  const requiresReview = Boolean(issueCount || summary?.orderLimitNotice);
  const reviewLabel = issueCount === 1 ? "Revisar 1 item" : `Revisar ${issueCount} itens`;
  const delivery = useDeliveryCep();
  const mode = useDeliveryMode(jtEnabled);
  const shipping = jtEnabled && mode === "JT";
  const rate = useJtRate(shipping && packageReady && !loading, delivery.cep, cart, subtotal, firstQuoteRef);
  const totalLabel = shipping ? "Total com frete" : jtEnabled ? "Total dos produtos" : "Total sem frete";
  const total = verified && (!shipping || rate.quote)
    ? money(verified.totalCents + (shipping ? rate.quote?.freteCentavos ?? 0 : 0)) : "—";
  const needsCep = shipping && !!verified && hasValidLines && packageReady && !rate.quote;
  const belowMinimum = jtEnabled && !!verified && hasValidLines && packageReady && !minimumReached;
  const focusedDelivery = useRef(false);
  useEffect(() => {
    if (!jtEnabled || !verified || !packageReady || focusedDelivery.current ||
        window.location.hash !== "#rg-delivery-options") return;
    const group = document.getElementById("rg-delivery-options");
    if (!group) return;
    focusedDelivery.current = true;
    group.querySelector<HTMLInputElement>("input:checked")?.focus({ preventScroll: true });
    group.scrollIntoView({ block: "start" });
  }, [jtEnabled, verified, packageReady]);
  const checkingAdd = useChecking();
  const checkoutDisabled = checkingAdd || needsCep || loading || Boolean(error) || !hasValidLines || !minimumReached || !packageReady;
  const checkoutLabel = checkingAdd || loading
    ? "Conferindo pedido..."
    : belowMinimum ? "Complete o pedido mínimo"
    : needsCep
    ? rate.loading ? "Calculando…" : rate.manual ? "Frete a confirmar" : "Informe o CEP"
    : error
      ? "Resumo indisponível"
      : summary?.orderLimitNotice
        ? "Reduza a quantidade"
        : !packageReady
          ? "Ajuste o pedido"
          : minimumReached
            ? "Continuar pedido"
            : "Complete o pedido mínimo";

  return (
    <section className={"checkout-shell " + styles.cart}>
      <div className="cart-panel">
        <p className="eyebrow">Pedido de atacado</p>
        <h1>Monte seu pedido</h1>
        <section className="minimum-order" data-ready={minimumReached && !requiresReview} aria-label="Pedido mínimo">
          <div className="minimum-order-copy">
            <span>{siteConfig.wholesale.minimumOrderTitle}</span>
            <strong>{money(minimum)}</strong>
            <p aria-live="polite">{!verified
              ? error ? "Resumo indisponível." : loading ? "Conferindo pedido..." : "Adicione produtos para começar."
              : minimumReached
              ? requiresReview ? "Mínimo atingido. Revise os itens." : "Pedido mínimo para atacado atingido."
              : "Faltam " + money(minimum - subtotal) + " para atingir o mínimo."}</p>
          </div>
          <div className="minimum-order-meter" aria-hidden="true"><span style={{ width: progress + "%" }} /></div>
          <Link href="/categoria/all?sort=price-asc">Adicionar mais produtos</Link>
        </section>
        {!cart.length ? (
          <div className="empty-state">
            <strong>Seu pedido está vazio</strong>
            <p>Escolha produtos do catálogo ou veja os destaques para montar seu pedido mínimo de atacado.</p>
            <div className="empty-actions">
              <Link className="button primary" href="/categoria/all">
                Explorar catálogo
              </Link>
              <Link className="button secondary" href="/promocoes">
                Ver destaques
              </Link>
            </div>
          </div>
        ) : loading && !summary ? (
          <div className={"empty-state " + styles.loadingCart} role="status">
            <strong>Carregando resumo</strong>
            <p>Estamos conferindo preços, embalagens e disponibilidade dos itens do seu pedido.</p>
          </div>
        ) : error ? (
          <div className="empty-state">
            <strong>Resumo indisponível</strong>
            <p role="status">Não foi possível carregar o resumo. Seus itens continuam no carrinho.</p>
            <div className="empty-actions">
              <button
                type="button"
                className="button primary"
                onClick={refresh}
              >
                Tentar novamente
              </button>
              <Link className="button secondary" href="/categoria/all">
                Voltar ao catálogo
              </Link>
            </div>
          </div>
        ) : null}
        <StableEditor cart={cart} summary={summary} loading={loading} refresh={refresh} />
      </div>
      <aside className="summary-panel" data-delivery-quoted={jtEnabled && (!shipping || rate.quote) ? "yes" : undefined}>
        <div className="summary-block">
          <h2>Resumo do pedido</h2>
          <div>
            <span>Subtotal</span>
            <strong>{verified ? money(subtotal) : "—"}</strong>
          </div>
          {jtEnabled ? (cart.length > 0 && (packageReady || loading) ?
            <>
              <DeliveryChoice mode={mode} onChange={chooseDelivery} />
              {shipping ? <JtDelivery rate={rate} input={delivery} lines={lines} onRetry={refresh} /> :
                <div><span>Frete cobrado pela loja</span><strong>{money(0)}</strong></div>}
            </> : null) : (
            <div>
              <span>Frete</span>
              <strong>Cobrado separadamente</strong>
            </div>
          )}
          <div className="summary-total">
            <span>{totalLabel}</span>
            <strong>{total}</strong>
          </div>
          {!jtEnabled && <p>Você paga os produtos no site. O atendimento informa o frete e o prazo pelo WhatsApp; o frete é pago separadamente, após sua aprovação.</p>}
          {summary?.orderLimitNotice ? <p role="status">{summary.orderLimitNotice}</p> : null}
        </div>
        {issueCount ? (
          <a className="button primary wide" href="#cart-issues">{reviewLabel}</a>
        ) : cart.length > 0 ? (
          <CustomerCheckoutButton className="button primary wide" disabled={checkoutDisabled}>
            {checkoutLabel}
          </CustomerCheckoutButton>
        ) : (
          <Link className="button primary wide disabled" href="/categoria/all">
            Montar pedido
          </Link>
        )}
        {!jtEnabled && <div className="delivery-note">
          <Link href="/entrega">Entrega, retirada e outras opções</Link>
        </div>}
        <StoreTrustSignals signals={trustSignals} compact />
        {hasValidLines && minimumReached && packageReady && !loading ? (
          <StableRecommendations
            compact
            recommendations={recommendations}
            title={siteConfig.productConversion.completionReachedTitle}
            body={siteConfig.productConversion.completionReachedBody}
          />
        ) : null}
        {lines.length > 0 && !loading && !rate.manual && (shipping && requiresReview
          ? <JtDeliverySupport cep={delivery.cep} lines={lines} className="button secondary wide" />
          : <StableInquiry lines={lines} />)}
      </aside>
      {cart.length > 0 ? (
        <div className="mobile-checkout-bar cart-checkout-bar" role="region" aria-label="Continuar pedido de atacado">
          {error ? (
            <div role="status">
              <span>Resumo</span>
              <strong>Indisponível</strong>
              <small>Itens no carrinho</small>
            </div>
          ) : (
            <div>
              <span>{needsCep || belowMinimum ? "Produtos" : totalLabel}</span>
              <strong>{needsCep || belowMinimum ? money(subtotal) : total}</strong>
              <small>{belowMinimum ? "Faltam " + money(minimum - subtotal) : mode !== "JT" ? deliveryName(mode) : jtEnabled ? rate.quote ? "Frete de " + money(rate.quote.freteCentavos) : rate.manual ? "Frete a confirmar" : verified ? "Frete pelo CEP" : "Conferindo pedido…" : "Frete pago separadamente"}</small>
            </div>
          )}
          {error ? (
            <button type="button" className="button primary" onClick={refresh} disabled={checkingAdd}>
              Tentar novamente
            </button>
          ) : issueCount ? <a className="button primary" href="#cart-issues">{reviewLabel}</a> : belowMinimum ? (
            <Link className="button primary" href="/categoria/all?sort=price-asc">Ver produtos</Link>
          ) : needsCep ? (
            <a className="button primary" href="#rg-delivery-options" onClick={event => {
              const group = document.getElementById(rate.manual ? "frete" : "rg-delivery-options");
              if (!group) return;
              event.preventDefault();
              group.querySelector<HTMLElement>(rate.manual ? "[data-delivery-help]" : "input:checked")?.focus({ preventScroll: true });
              group.scrollIntoView({ block: "start" });
            }}>
              {rate.loading ? "Calculando…" : rate.manual ? "Conferir frete" : "Escolher entrega"}
            </a>
          ) :
          <CustomerCheckoutButton className="button primary" disabled={checkoutDisabled}>
            {checkoutLabel}
          </CustomerCheckoutButton>}
        </div>
      ) : null}
    </section>
  );
}
