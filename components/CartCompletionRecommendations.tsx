"use client";

import { IntentLink } from "@/components/IntentLink";
import { useEffect, useRef, useState } from "react";
import { notifyQuickPurchaseOpen, readCart, writeCart } from "@/components/CartCount";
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
  const [addedSlug, setAddedSlug] = useState("");
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, []);

  if (!recommendations.length) return null;

  function addRecommendation(recommendation: CartCompletionRecommendation) {
    const cart = readCart();
    const existing = cart.find((item) => item.slug === recommendation.slug);
    const nextQuantity = addWholesalePackageQuantity(
      existing?.quantity || 0,
      recommendation.packagePieces,
      recommendation.quantityLimit
    );
    if (nextQuantity <= 0 || nextQuantity === existing?.quantity) return;
    if (existing) existing.quantity = nextQuantity;
    else cart.push({ slug: recommendation.slug, quantity: nextQuantity });
    writeCart(cart);
    trackShoppingStage("cart_add");
    if (openDrawerOnAdd) notifyQuickPurchaseOpen();
    setAddedSlug(recommendation.slug);
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => setAddedSlug(""), 1200);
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
      <div className="completion-list">
        {recommendations.map((recommendation) => {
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
                type="button"
                onClick={(event) => {
                  if (requireCustomerSession({ intent: "add_to_cart", onSuccess: () => addRecommendation(recommendation), trigger: event.currentTarget })) {
                    addRecommendation(recommendation);
                  }
                }}
              >
                {isAdded ? siteConfig.productConversion.completionAddedCta : "Adicionar 1 embalagem"}
              </button>
            </article>
          );
        })}
      </div>
    </section>
  );
}
