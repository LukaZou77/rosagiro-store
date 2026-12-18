"use client";

import Link from "next/link";
import styles from "./CartEditor.module.css";
import { useEffect } from "react";
import { readCart, useCart } from "./CartCount";
import { rememberCart } from "./CartReminder";
import { useShopScope } from "./ShopScope";
import { adjustedQuantity, CartEditor } from "./CartEditor";
import { CartInquiry } from "./CartInquiry";
import { useCartReview } from "./CartReview";
import { CartCompletionRecommendations } from "@/components/CartCompletionRecommendations";
import { CustomerCheckoutButton } from "@/components/CustomerSession";
import { StoreTrustSignals } from "@/components/StoreTrustSignals";
import { money } from "@/lib/money";
import { siteConfig } from "@/lib/site-config";

export function CartClient({ trustSignals }: { trustSignals: string[] }) {
  const cart = useCart();
  const { summary, loading, error, refresh } = useCartReview(cart);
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
  const reviewedLines = lines.map((line) => {
    if (line.available && line.packageValid) return { line, issue: null };
    const adjustment = adjustedQuantity(line);
    return {
      line,
      issue: {
        slug: line.slug,
        name: line.name,
        adjustment,
        details: adjustment
          ? `Ajuste de ${line.requestedQuantity} para ${adjustment} un.`
          : "Remova o item para continuar."
      }
    };
  });
  const lineIssues = reviewedLines.flatMap(({ issue }) => issue ? [issue] : []);
  const firstIssue = lineIssues[0];
  const requiresReview = Boolean(firstIssue || summary?.orderLimitNotice);
  const checkoutDisabled = loading || Boolean(error) || !hasValidLines || !minimumReached || !packageReady;
  const checkoutLabel = loading
    ? "Conferindo pedido..."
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
        <CartEditor cart={cart} summary={summary} refresh={refresh} />
      </div>
      <aside className="summary-panel">
        <div className="summary-block">
          <h2>Resumo do pedido</h2>
          <div>
            <span>Subtotal</span>
            <strong>{verified ? money(subtotal) : "—"}</strong>
          </div>
          <div>
            <span>Frete</span>
            <strong>Cobrado separadamente</strong>
          </div>
          <div className="summary-total">
            <span>Total sem frete</span>
            <strong>{verified ? money(verified.totalCents) : "—"}</strong>
          </div>
          <p>Você paga os produtos no site. O atendimento informa o frete e o prazo pelo WhatsApp; o frete é pago separadamente, após sua aprovação.</p>
          {summary?.orderLimitNotice ? <p role="status">{summary.orderLimitNotice}</p> : null}
        </div>
        {firstIssue ? (
          <section className="cart-issues" id="cart-issues" tabIndex={-1} aria-labelledby="cart-issues-title">
            <h3 id="cart-issues-title">Revise os itens para continuar</h3>
            <ul>
              {lineIssues.map((issue) => (
                <li key={issue.slug}>
                  <a href={`#cart-item-${encodeURIComponent(issue.slug)}`}>
                    <strong>{issue.name}</strong>
                    <span>{issue.details}</span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {cart.length > 0 ? (
          <CustomerCheckoutButton className="button primary wide" disabled={checkoutDisabled}>
            {checkoutLabel}
          </CustomerCheckoutButton>
        ) : (
          <Link className="button primary wide disabled" href="/categoria/all">
            Montar pedido
          </Link>
        )}
        <div className="delivery-note">
          <Link href="/entrega">Entrega, retirada e outras opções</Link>
        </div>
        <StoreTrustSignals signals={trustSignals} compact />
        {hasValidLines && minimumReached && !loading ? (
          <CartCompletionRecommendations
            compact
            recommendations={recommendations}
            title={siteConfig.productConversion.completionReachedTitle}
            body={siteConfig.productConversion.completionReachedBody}
          />
        ) : null}
        {lines.length > 0 && !loading && <CartInquiry lines={lines} />}
      </aside>
      {cart.length > 0 ? (
        <div className="mobile-checkout-bar cart-checkout-bar" role="region" aria-label="Continuar pedido de atacado">
          {firstIssue ? (
            <a className="cart-checkout-issue" href={lineIssues.length > 1 ? "#cart-issues" : `#cart-item-${encodeURIComponent(firstIssue.slug)}`}>
              <strong>{lineIssues.length > 1 ? `Revisar ${lineIssues.length} itens` : firstIssue.name}</strong>
              <small>{lineIssues.length > 1 ? "Ver itens e quantidades" : firstIssue.details}</small>
            </a>
          ) : null}
          <div>
            <span>Total sem frete</span>
            <strong>{verified ? money(verified.totalCents) : "—"}</strong>
            <small>Frete pago separadamente</small>
          </div>
          <CustomerCheckoutButton className="button primary" disabled={checkoutDisabled}>
            {checkoutLabel}
          </CustomerCheckoutButton>
        </div>
      ) : null}
    </section>
  );
}
