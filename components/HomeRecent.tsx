"use client";

import { createContext, Fragment, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useShopScope } from "./ShopScope";
import { emptyLibrary, validSlug } from "@/lib/shopping-library";
import { library, listen, markSelectionEntry } from "@/lib/shopping-library-client";
import type { RecentProduct } from "@/app/recent-products";
import styles from "./HomeRecent.module.css";

const emptyProducts: RecentProduct[] = [];
const RecentContext = createContext({ products: emptyProducts, loading: false, failed: false, retry: () => {} });

export function HomeRecentProvider({ children, loadRecent }: {
  children: ReactNode;
  loadRecent: (slugs: string[]) => Promise<RecentProduct[]>;
}) {
  const scope = useShopScope();
  const recent = useSyncExternalStore(listen, () => library(scope).recent, () => emptyLibrary.recent);
  const request = JSON.stringify(recent.map(item => item.slug).filter(validSlug).slice(0, 4));
  const [attempt, setAttempt] = useState(0);
  const [response, setResponse] = useState<{
    scope: string; request: string; attempt: number; products: RecentProduct[]; failed: boolean;
  }>();

  useEffect(() => {
    if (!scope || request === "[]") return;
    let current = true;
    const keys: string[] = JSON.parse(request);
    loadRecent(keys).then(products => {
      if (current) setResponse({ scope, request, attempt, products, failed: false });
    }).catch(() => {
      if (current) setResponse({ scope, request, attempt, products: emptyProducts, failed: true });
    });
    return () => { current = false; };
  }, [scope, request, attempt, loadRecent]);

  const visible = response && response.scope === scope && response.request === request && response.attempt === attempt
    ? response
    : undefined;
  const value = {
    products: visible?.products ?? emptyProducts,
    loading: !!scope && request !== "[]" && !visible,
    failed: visible?.failed === true,
    retry: () => setAttempt(value => value + 1)
  };
  return <RecentContext.Provider value={value}>{children}</RecentContext.Provider>;
}

export function useHomeRecent() {
  return useContext(RecentContext);
}

export function HomeRecentShelf() {
  const { products, loading, failed, retry } = useHomeRecent();
  if (!products.length && !loading && !failed) return null;
  return (
    <section className={`section home-first-shelf ${styles.shelf}`} aria-labelledby="home-recent-title" aria-busy={loading}>
      <div className="section-heading">
        <h2 id="home-recent-title">Vistos recentemente</h2>
        <Link
          className="rg-all-link"
          href="/minha-selecao?aba=recentes"
          prefetch={false}
          onNavigate={markSelectionEntry}
        >
          Ver todos <ArrowRight size={18} aria-hidden />
        </Link>
      </div>
      {loading && <p className={styles.status} role="status">Carregando produtos…</p>}
      {failed && <div className={styles.status} role="status">
        Não foi possível carregar os produtos.
        <button type="button" className={styles.retry} onClick={retry}>Tentar novamente</button>
      </div>}
      {products.length > 0 && <div className="product-grid">
        {products.map(({ card, suggestion }) => <Fragment key={suggestion.slug}>{card}</Fragment>)}
      </div>}
    </section>
  );
}
