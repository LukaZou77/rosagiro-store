"use client";

import { IntentLink } from "@/components/IntentLink";
import { useEffect, useRef, useState } from "react";
import { notifyQuickPurchaseOpen, readCart, writeCart } from "@/components/CartCount";
import { reviewCart } from "./CartReview";
import { useContinuous } from "./ShopScope";
import { useCustomerSession } from "@/components/CustomerSession";
import { OptimizedProductImage } from "@/components/OptimizedProductImage";
import type { CartCompletionRecommendation } from "@/lib/cart-completion";
import { money } from "@/lib/money";
import { trackShoppingStage } from "@/lib/shopping-journey-client";
import { siteConfig } from "@/lib/site-config";
import { addWholesalePackageQuantity } from "@/lib/wholesale-order";

type Props = {
  recommendations: CartCompletionRecommendation[];
  title?: string;
  body?: string;
  compact?: boolean;
  openDrawerOnAdd?: boolean;
};

export function CartCompletionRecommendations({
  recommendations,
  title = siteConfig.productConversion.completionTitle,
  body = siteConfig.productConversion.completionBody,
  compact = false,
  openDrawerOnAdd = false
}: Props) {
  const { requireCustomerSession } = useCustomerSession();
  const { enabled } = useContinuous();
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const pending = useRef<AbortController | null>(null);
  const [addedSlug, setAddedSlug] = useState("");
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      pending.current?.abort();
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, []);

  if (!recommendations.length) return null;

  async function addRecommendation(recommendation: CartCompletionRecommendation) {
    if (pending.current) return;
    setNotice("");
    const cart = readCart();
    const existing = cart.find((item) => item.slug === recommendation.slug);
    const nextQuantity = addWholesalePackageQuantity(
      existing?.quantity || 0,
      recommendation.packagePieces,
      recommendation.quantityLimit
    );
    if (nextQuantity !== (existing?.quantity ?? 0) + recommendation.packagePieces) {
      setNotice("Confira a quantidade deste produto no carrinho.");
      return;
    }
    const next = existing ? cart.map(line => line.slug === recommendation.slug ? { ...line, quantity: nextQuantity } : line)
      : [...cart, { slug: recommendation.slug, quantity: nextQuantity }];
    const controller = new AbortController();
    pending.current = controller;
    setBusy(recommendation.slug);
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const review = await reviewCart(next, controller.signal);
      const line = review.lines.find(item => item.slug === recommendation.slug);
      if (!line?.available || !line.packageValid || review.orderLimitNotice ||
        line.packagePriceCents !== recommendation.packagePriceCents || line.packagePieces !== recommendation.packagePieces) {
        setNotice("A oferta mudou. Confira o preço e a disponibilidade na página do produto.");
        return;
      }
      if (JSON.stringify(readCart()) !== JSON.stringify(cart) || controller.signal.aborted) {
        setNotice("O pedido mudou. Confira o carrinho e tente novamente.");
        return;
      }
      writeCart(next);
      trackShoppingStage("cart_add");
      if (openDrawerOnAdd && !enabled) notifyQuickPurchaseOpen();
      setAddedSlug(recommendation.slug);
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      timeoutRef.current = setTimeout(() => setAddedSlug(""), 1200);
    } catch {
      setNotice("Não foi possível conferir a oferta. Tente novamente.");
    } finally {
      clearTimeout(timer);
      pending.current = null;
      setBusy("");
    }
  }

  return (
    <section className={compact ? "completion-panel compact" : "completion-panel"} aria-label={title}>
      <div className="completion-header">
        <div>
          <span>{siteConfig.productConversion.completionEyebrow}</span>
          <h2>{title}</h2>
        </div>
        <p>{body}</p>
      </div>
      {notice && <p role="alert">{notice}</p>}
      <div className="completion-list">
        {recommendations.slice(0, 4).map((recommendation) => {
          const isAdded = addedSlug === recommendation.slug;

          return (
            <article className="completion-item" key={recommendation.slug}>
              <IntentLink className="completion-image" href={`/produto/${recommendation.slug}`} aria-label={recommendation.name}>
                <OptimizedProductImage src={recommendation.image} alt={recommendation.name} fill sizes="96px" />
              </IntentLink>
              <div className="completion-copy">
                <span>{recommendation.reason}</span>
                <IntentLink href={`/produto/${recommendation.slug}`}>
                  <strong>{recommendation.name}</strong>
                </IntentLink>
                <small>{recommendation.brandName ? `${recommendation.brandName} / ` : ""}Disponível</small>
                <small>Embalagem fechada com {recommendation.packagePieces} {recommendation.packagePieces === 1 ? "unidade" : "unidades"}</small>
                <div className="completion-price">
                  <b>{money(recommendation.packagePriceCents)} por embalagem</b>
                </div>
              </div>
              <button
                type="button" disabled={!!busy || isAdded}
                onClick={(event) => {
                  if (requireCustomerSession({ intent: "add_to_cart", onSuccess: () => addRecommendation(recommendation), trigger: event.currentTarget })) {
                    addRecommendation(recommendation);
                  }
                }}
              >
                {busy === recommendation.slug ? "Conferindo…" : isAdded ? siteConfig.productConversion.completionAddedCta : "Adicionar 1 embalagem"}
              </button>
            </article>
          );
        })}
      </div>
    </section>
  );
}
