"use client";

import Link from "next/link";
import { useState } from "react";
import type { CompletionPlan } from "@/lib/cart-completion-plans";
import { money } from "@/lib/money";
import { cartContentsLabel, referenceQuantityUnit } from "@/lib/store-sales-lot";
import { OptimizedProductImage } from "./OptimizedProductImage";
import { useCustomerSession } from "./CustomerSession";
import styles from "./CartEditor.module.css";

export function CartPlanPicker({ plans, subtotal, busy, add, close }: {
  plans: CompletionPlan[];
  subtotal: number;
  busy: boolean;
  add: (plan: CompletionPlan, customerId?: string) => void;
  close?: () => void;
}) {
  const [index, pick] = useState(0);
  const { requireCustomerSession } = useCustomerSession();
  const choice = plans[index] ?? plans[0];
  if (!choice) return null;
  return <section data-cart-suggestions="" tabIndex={-1} className={styles.plans} aria-label="Sugestões para completar o pedido">
    <h3>Sugestões para completar o pedido</h3>
    <div className={styles.choices} role="group" aria-label="Valor a acrescentar">
      {plans.map((plan, n) => <button key={plan.amount} type="button" disabled={busy}
        aria-pressed={plan === choice} onClick={() => pick(n)}>+ {money(plan.amount)}</button>)}
    </div>
    <div aria-live="polite" className={styles.detail}>
      {choice.items.map(item => <Link key={item.slug} href={"/produto/" + item.slug} onClick={close} className={styles.product}>
        {item.image && <OptimizedProductImage src={item.image} alt={item.name} width={52} height={52} sizes="52px" />}
        <span><b>{item.name}</b>
          <small>{item.packs} × {money(item.packagePriceCents)} · {item.referenceUnit === "lote"
            ? item.packs * item.packagePieces + " " + referenceQuantityUnit(item.slug)
            : cartContentsLabel(item.slug, item.packs * item.packagePieces, item.packagePieces)}</small>
        </span>
      </Link>)}
      <div className={styles.bar}>
        <span>Novo total <strong>{money(subtotal + choice.amount)}</strong></span>
        <button type="button" disabled={busy} className="button primary" onClick={event => {
          if (requireCustomerSession({
            intent: "add_to_cart", trigger: event.currentTarget,
            onSuccess: customer => requestAnimationFrame(() => add(choice, customer.id))
          })) add(choice);
        }}>
          {busy ? "Conferindo…" : "Adicionar " + choice.packs + (choice.packs === 1 ? " embalagem" : " embalagens")}
        </button>
      </div>
    </div>
  </section>;
}
