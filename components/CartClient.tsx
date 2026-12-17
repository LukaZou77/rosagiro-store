"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { cartLineKey, sameCartLine, useCart, writeCart } from "@/components/CartCount";
import { CartCompletionRecommendations } from "@/components/CartCompletionRecommendations";
import { CustomerCheckoutButton } from "@/components/CustomerSession";
import { MinimumOrderNotice } from "@/components/MinimumOrderNotice";
import { OptimizedProductImage } from "@/components/OptimizedProductImage";
import { StoreTrustSignals } from "@/components/StoreTrustSignals";
import { WhatsAppLink } from "@/components/WhatsAppLink";
import { useWhatsAppPhone } from "@/components/WhatsAppProvider";
import type { CartSummary } from "@/lib/cart-summary";
import { isKitDisplay, referenceQuantityUnit, cartContentsLabel, isStoreSalesLot, salesLotNote } from "@/lib/store-sales-lot";
import { money } from "@/lib/money";
import { siteConfig } from "@/lib/site-config";
import { addWholesalePackageQuantity, roundUpToWholesalePackage } from "@/lib/wholesale-order";
import { buildCartWhatsAppHref } from "@/lib/whatsapp";

type CartSummaryState = {
  key: string;
  data: CartSummary;
};

function cleanCart(next: Array<{ slug: string; quantity: number }>) {
  return next.filter((item) => item.quantity > 0);
}

export function CartClient({ trustSignals }: { trustSignals: string[] }) {
  const cart = useCart();
  const whatsappPhone = useWhatsAppPhone();
  const cartKey = useMemo(() => JSON.stringify(cart), [cart]);
  const [summaryState, setSummaryState] = useState<CartSummaryState | null>(null);
  const [errorState, setErrorState] = useState<{ key: string; message: string } | null>(null);
  const [summaryAttempt, setSummaryAttempt] = useState(0);

  useEffect(() => {
    if (!cart.length) {
      return;
    }

    const controller = new AbortController();
    fetch("/api/cart/summary", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: cart }),
      signal: controller.signal
    })
      .then(async (response) => {
        const data = (await response.json()) as CartSummary;
        if (!response.ok) throw new Error(data.error || "Não foi possível carregar o resumo.");
        if (controller.signal.aborted) return;
        setSummaryState({ key: cartKey, data });
        setErrorState(null);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setErrorState({ key: cartKey, message: "Não foi possível carregar o resumo. Seus itens continuam no carrinho." });
      });

    return () => controller.abort();
  }, [cart, cartKey, summaryAttempt]);

  const summary = cart.length && summaryState?.key === cartKey ? summaryState.data : null;
  const error = cart.length && errorState?.key === cartKey ? errorState.message : "";
  const loading = cart.length > 0 && !summary && !error;
  const lines = useMemo(() => summary?.lines ?? [], [summary]);
  const subtotal = summary?.subtotalCents || 0;
  const total = summary?.totalCents || subtotal;
  const recommendations = summary?.recommendations || [];
  const minimumReached = summary?.minimumReached ?? subtotal >= siteConfig.wholesale.minimumOrderCents;
  const packageReady = summary?.packageReady ?? false;
  const whatsappItems = useMemo(
    () =>
      lines
        .filter((line) => line.available && line.packageValid && line.quantity > 0)
        .map((line) => ({
          slug: line.slug,
          quantity: line.quantity,
          packagePieces: line.packagePieces,
          lineTotalCents: line.lineTotalCents,
          product: {
            name: line.name,
            priceCents: line.priceCents,
            brand: { name: line.brandName }
          }
        })),
    [lines]
  );
  const whatsappHref = useMemo(() => buildCartWhatsAppHref(whatsappItems, subtotal, whatsappPhone, lines), [whatsappItems, subtotal, whatsappPhone, lines]);
  const hasValidLines = whatsappItems.length > 0;
  const reviewedLines = lines.map((line) => {
    if (line.available && line.packageValid) return { line, issue: null };
    const nextQuantity = line.active && line.packagePriceCents
      ? roundUpToWholesalePackage(line.requestedQuantity, line.packagePieces, line.quantityLimit)
      : 0;
    const adjustedQuantity = nextQuantity > 0 && nextQuantity !== line.requestedQuantity ? nextQuantity : 0;
    return {
      line,
      issue: {
        slug: line.slug,
        name: line.name,
        adjustedQuantity,
        details: adjustedQuantity
          ? `Ajuste de ${line.requestedQuantity} para ${adjustedQuantity} un.`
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

  function update(next: Array<{ slug: string; quantity: number }>) {
    writeCart(cleanCart(next));
  }

  function updateQuantity(slug: string, quantity: number) {
    update(cart.map((item) => sameCartLine(item, slug) ? { ...item, quantity } : item));
  }

  return (
    <section className="checkout-shell">
      <div className="cart-panel">
        <p className="eyebrow">Pedido de atacado</p>
        <h1>Monte seu pedido</h1>
        <MinimumOrderNotice subtotalCents={subtotal} requiresReview={requiresReview} />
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
        ) : loading ? (
          <div className="empty-state" role="status">
            <strong>Carregando resumo</strong>
            <p>Estamos conferindo preços, embalagens e disponibilidade dos itens do seu pedido.</p>
          </div>
        ) : error ? (
          <div className="empty-state">
            <strong>Resumo indisponível</strong>
            <p role="status">{error}</p>
            <div className="empty-actions">
              <button
                type="button"
                className="button primary"
                onClick={() => {
                  setErrorState(null);
                  setSummaryAttempt((attempt) => attempt + 1);
                }}
              >
                Tentar novamente
              </button>
              <Link className="button secondary" href="/categoria/all">
                Voltar ao catálogo
              </Link>
            </div>
          </div>
        ) : lines.length ? (
          reviewedLines.map(({ line, issue }) => {
            const packagePieces = line.packagePieces ?? 0;
            const adjustedQuantity = issue?.adjustedQuantity ?? 0;
            const nextQuantity = addWholesalePackageQuantity(line.requestedQuantity, packagePieces, line.quantityLimit);

            return (
              <article
                className={line.available ? "cart-row" : "cart-row muted"}
                key={cartLineKey({ slug: line.slug })}
                id={issue ? `cart-item-${line.slug}` : undefined}
                tabIndex={issue ? -1 : undefined}
                aria-labelledby={issue ? `cart-item-title-${line.slug}` : undefined}
              >
                {line.image ? (
                  <OptimizedProductImage src={line.image} alt={line.name} width={80} height={96} sizes="80px" />
                ) : (
                  <div className="quick-line-placeholder" aria-hidden="true" />
                )}
                <div>
                  {line.brandName ? <span>{line.brandName}</span> : null}
                  <strong id={issue ? `cart-item-title-${line.slug}` : undefined}>{line.name}</strong>
                  {line.packagePriceCents && packagePieces ? (
                    <small>{money(line.packagePriceCents)} por {line.referenceUnit ?? "embalagem"} · aprox. {money(line.priceCents)} por {isKitDisplay(line.slug, packagePieces) ? "kit" : "unidade"}</small>
                  ) : null}
                  {packagePieces ? (
                    <small>
                      {line.referenceUnit === "lote"
                        ? line.packageValid
                          ? `${line.packageCount} ${line.packageCount === 1 ? "lote" : "lotes"} · ${line.requestedQuantity} ${referenceQuantityUnit(line.slug)}`
                          : `Lote com ${packagePieces} ${referenceQuantityUnit(line.slug)}`
                        : line.packageValid
                        ? `${line.packageCount} ${line.packageCount === 1 ? "embalagem" : "embalagens"} fechada${line.packageCount === 1 ? "" : "s"} · ${cartContentsLabel(line.slug, line.requestedQuantity, packagePieces)}`
                        : `Embalagem fechada com ${packagePieces} ${packagePieces === 1 ? "unidade" : "unidades"}`}
                    </small>
                  ) : null}
                  {line.packagePieces ? (
                    <small>{line.chosenReference
                      ? "Referência escolhida: " + line.chosenReference
                      : isStoreSalesLot(line) ? salesLotNote : "Cores e variações conforme a composição original da embalagem."}</small>
                  ) : null}
                  {line.catalogConfirmationRequired && line.warning ? <br /> : null}
                  {line.warning ? <em>{line.warning}</em> : null}
                  {line.referencePath ? <Link href={line.referencePath}>Escolher referência</Link> : null}
                </div>
                {adjustedQuantity ? (
                  <button
                    type="button"
                    className="button secondary cart-line-adjust"
                    onClick={() => updateQuantity(line.slug, adjustedQuantity)}
                  >
                    {`Ajustar para ${adjustedQuantity} un.`}
                  </button>
                ) : line.available && line.packageValid ? (
                  <div className="qty-control">
                    <button
                      type="button"
                      aria-label={line.referenceUnit === "lote" ? "Diminuir um lote" : "Diminuir uma embalagem"}
                      onClick={() => updateQuantity(line.slug, line.requestedQuantity - packagePieces)}
                    >
                      -
                    </button>
                    <span>{line.packageCount} {line.referenceUnit === "lote" ? (line.packageCount === 1 ? "lote" : "lotes") : "emb."}</span>
                    <button
                      type="button"
                      aria-label={line.referenceUnit === "lote" ? "Aumentar um lote" : "Aumentar uma embalagem"}
                      onClick={() => updateQuantity(line.slug, nextQuantity)}
                      disabled={nextQuantity <= line.requestedQuantity}
                    >
                      +
                    </button>
                  </div>
                ) : null}
                <button type="button" className="remove-button" onClick={() => update(cart.filter((item) => !sameCartLine(item, line.slug)))}>
                  Remover
                </button>
              </article>
            );
          })
        ) : (
          <div className="empty-state">
            <strong>Nenhum item disponível</strong>
            <p>Os itens do carrinho não estão disponíveis agora. Remova-os ou fale com o atendimento.</p>
          </div>
        )}
      </div>
      <aside className="summary-panel">
        <div className="summary-block">
          <h2>Resumo do pedido</h2>
          <div>
            <span>Subtotal</span>
            <strong>{money(subtotal)}</strong>
          </div>
          <div>
            <span>Frete</span>
            <strong>Cobrado separadamente</strong>
          </div>
          <div className="summary-total">
            <span>Total sem frete</span>
            <strong>{money(total)}</strong>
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
        {lines.length > 0 ? (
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
        {hasValidLines ? (
          <CartCompletionRecommendations
            compact
            recommendations={recommendations}
            title={minimumReached ? siteConfig.productConversion.completionReachedTitle : siteConfig.productConversion.completionTitle}
            body={minimumReached ? siteConfig.productConversion.completionReachedBody : siteConfig.productConversion.completionBody}
          />
        ) : null}
        {hasValidLines || lines.some((line) => line.catalogConfirmationRequired) ? (
          <WhatsAppLink href={whatsappHref} className="button secondary wide">
            {hasValidLines ? siteConfig.whatsapp.cartCta : "Consultar estoque no WhatsApp"}
          </WhatsAppLink>
        ) : null}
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
            <strong>{summary ? money(total) : "—"}</strong>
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
