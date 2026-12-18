"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CartSummary } from "@/lib/cart-summary";
import { recordPackages, type CartLine } from "./CartCount";
import { previewCart } from "./CartEditing";

export async function reviewCart(items: CartLine[], signal: AbortSignal, summaryOnly = true) {
  const response = await fetch("/api/cart/summary", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ items, summaryOnly }), signal
  });
  if (!response.ok) throw new Error("Resumo indisponível.");
  const data = await response.json() as CartSummary;
  if (data.error || items.length !== data.lines.length ||
      items.some((item, i) => item.slug !== data.lines[i].slug || item.quantity !== data.lines[i].requestedQuantity)) {
    throw new Error("Resumo desatualizado.");
  }
  if (!signal.aborted) recordPackages(data.lines);
  return data;
}

export function useCartReview(cart: CartLine[], cycle = 0, summaryOnly = false) {
  const [attempt, retry] = useState(0);
  const refresh = useCallback(() => retry(n => n + 1), []);
  useEffect(() => {
    const restored = (event: PageTransitionEvent) => { if (event.persisted) refresh(); };
    window.addEventListener("pageshow", restored);
    return () => window.removeEventListener("pageshow", restored);
  }, [refresh]);
  const request = useMemo(() => ({ cart, cycle, attempt }), [cart, cycle, attempt]);
  const [result, setResult] = useState<{ request: typeof request; data: CartSummary | null } | null>(null);
  const last = useRef<CartLine[]>([]);
  useEffect(() => {
    const previous = last.current;
    last.current = cart;
    if (!cart.length) return;
    const controller = new AbortController();
    let active = true;
    async function refreshSummary() {
      const timeout = setTimeout(() => controller.abort(), 15000);
      try {
        const data = await reviewCart(cart, controller.signal, summaryOnly);
        if (active) setResult(previous => {
          const rows = previous?.data?.lines;
          if (!rows) return { request, data };
          // Preserve row identities after revalidation when all server fields
          // still match. Pricing, stock, warnings and references are included.
          const bySlug = new Map(rows.map(row => [row.slug, row]));
          const lines = data.lines.map(row => {
            const prior = bySlug.get(row.slug);
            return prior && JSON.stringify(prior) === JSON.stringify(row) ? prior : row;
          });
          return { request, data: { ...data, lines } };
        });
      } catch {
        if (active) setResult({ request, data: null });
      } finally {
        clearTimeout(timeout);
      }
    }
    // Coalesce repeated steps on the same rows. Initial loads, retries and
    // changes to which products are in the order go to the server immediately.
    const stepping = cart !== previous && cart.length === previous.length && cart.every((line, i) => previous[i].slug === line.slug);
    const timer = stepping ? setTimeout(refreshSummary, 210) : undefined;
    if (!stepping) void refreshSummary();
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  }, [cart, request, summaryOnly]);
  const current = request === result?.request;
  const loading = cart.length > 0 && !current;
  const error = cart.length > 0 && current && !result.data;
  const summary = useMemo(() => {
    if (!cart.length || !result?.data || result.request.cycle !== cycle) return null;
    return current ? result.data : previewCart(result.data, cart);
  }, [cart, result, current, cycle]);
  return { summary, loading, error, refresh };
}
