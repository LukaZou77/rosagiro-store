"use client";

import { combinedFreightCopy } from "@/lib/freight-copy";
import Link from "next/link";
import { ChevronLeft, CircleHelp, Info, X } from "lucide-react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { freezeCartDisplay, subscribeQuickPurchaseOpen, useCart, useCartBadge, type CartLine } from "@/components/CartCount";
import { useCartReview } from "./CartReview";
import { ContinuousSwitch } from "@/components/StoreEnhancements";
import styles from "./CartEditor.module.css";
import { CartCompletionRecommendations } from "@/components/CartCompletionRecommendations";
import { AdditionStatus, useChecking } from "./PendingAdditions";
import { CustomerCheckoutButton } from "@/components/CustomerSession";
import { closeStoreDialog, trapStoreDialogFocus } from "@/components/storeDialog";
import { completionPlans } from "@/lib/cart-completion-plans";
import { money } from "@/lib/money";
import { siteConfig } from "@/lib/site-config";

const CartEditor = dynamic(() => import("./CartEditor").then(module => module.CartEditor));
const CartInquiry = dynamic(() => import("./CartInquiry").then(module => module.CartInquiry));
const empty: CartLine[] = [];

export function QuickPurchaseDrawer() {
  const pathname = usePathname();
  const cart = useCart();
  const checkingAdd = useChecking();
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const drawerRef = useRef<HTMLDialogElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const [requestCycle, setRequestCycle] = useState(0);
  const count = useCartBadge();
  const drawerDisabled = pathname === "/checkout";
  const drawerOpen = open && !drawerDisabled;

  const openDrawer = useCallback((opener?: HTMLElement | null) => {
    if (drawerDisabled) return;
    const activeElement = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const candidate = opener || activeElement;
    // Adding another item inside an already-open drawer must not replace the
    // external return-focus target with a control that will be hidden on close.
    if (!drawerRef.current?.open) {
      openerRef.current = candidate && candidate !== document.body && candidate !== document.documentElement ? candidate : null;
    }
    setRequestCycle((current) => current + 1);
    setOpen(true);
  }, [drawerDisabled]);

  const closeDrawer = useCallback(() => setOpen(false), []);

  useEffect(() => {
    return subscribeQuickPurchaseOpen(() => openDrawer());
  }, [openDrawer]);

  useLayoutEffect(() => {
    const drawer = drawerRef.current;
    if (!drawer) return;
    if (!drawerOpen) {
      closeStoreDialog(drawer, openerRef.current);
    } else if (!drawer.open) {
      freezeCartDisplay(true);
      window.dispatchEvent(new CustomEvent("rg:drawer", { detail: true }));
      drawer.showModal();
      closeButtonRef.current?.focus({ preventScroll: true });
    }
    if (drawerOpen) return () => { freezeCartDisplay(false); window.dispatchEvent(new CustomEvent("rg:drawer", { detail: false })); };
  }, [drawerOpen]);

  // Main shopping pages already read the package sizes. On secondary pages
  // only fetch a lightweight summary for a nonempty basket until it is opened.
  const needsBadge = !drawerDisabled && pathname !== "/" && pathname !== "/carrinho" &&
    pathname !== "/promocoes" && pathname !== "/minha-selecao" && !pathname.startsWith("/categoria/") && !pathname.startsWith("/produto/");
  const { summary, loading, error, refresh } = useCartReview(drawerOpen || needsBadge ? cart : empty, requestCycle, !drawerOpen);
  const plans = useMemo(() => summary ? completionPlans(summary) : [], [summary]);
  const hasValidLines = summary?.lines.some(line => line.available && line.packageValid);
  const issues = !loading && summary ? summary.lines.filter(line => !line.available || !line.packageValid) : [];
  const progress =
    summary && summary.minimumOrderCents > 0
      ? Math.min(100, Math.round((summary.subtotalCents / summary.minimumOrderCents) * 100))
      : 0;
  function showSuggestions() {
    const panel = drawerRef.current?.querySelector<HTMLElement>("[data-cart-suggestions]");
    panel?.focus({ preventScroll: true });
    panel?.scrollIntoView({ block: "start" });
  }
  const hideFloatingEntry =
    pathname === "/" ||
    pathname === "/carrinho" ||
    pathname.startsWith("/categoria/") ||
    pathname === "/promocoes" ||
    pathname === "/minha-selecao" ||
    pathname.startsWith("/produto/") ||
    drawerDisabled ||
    pathname.startsWith("/pagamento-simulado/") ||
    pathname.startsWith("/pedido/");

  return (
    <>
      {count > 0 && !hideFloatingEntry ? (
        <button
          className="quick-purchase-fab"
          type="button"
          hidden={drawerOpen}
          onClick={(event) => openDrawer(event.currentTarget)}
          aria-label="Abrir pedido rápido"
        >
          <span>Pedido</span>
          <strong>{count}</strong>
        </button>
      ) : null}
      <dialog
        className={"quick-drawer-shell " + styles.drawer}
        aria-label="Pedido rápido"
        ref={drawerRef}
        onCancel={(event) => {
          event.preventDefault();
          closeDrawer();
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) closeDrawer();
        }}
        onKeyDown={trapStoreDialogFocus}
      >
        <aside className="quick-drawer">
          <header className="quick-drawer-header">
            <div>
              <span>Pedido rápido</span>
              <h2>Meu carrinho</h2>
            </div>
            <button ref={closeButtonRef} type="button" onClick={closeDrawer} aria-label="Fechar pedido rápido">
              <X size={20} aria-hidden />
            </button>
          </header>

          <div className="quick-drawer-body">
            {drawerOpen && <AdditionStatus drawer />}
            {!cart.length ? (
              <div className="quick-empty">
                <strong>Pedido vazio</strong>
                <p>Adicione produtos para montar sua compra de atacado.</p>
                <Link className="button secondary wide" href="/categoria/all" onClick={closeDrawer}>
                  Ver catálogo
                </Link>
              </div>
            ) : loading && !summary ? (
              <div className="quick-loading" role="status">Carregando resumo do pedido...</div>
            ) : error ? (
              <div className="quick-empty">
                <strong>Resumo indisponível</strong>
                <p role="alert">Não foi possível conferir os itens. Seu pedido foi mantido.</p>
                <button type="button" className="button secondary" onClick={refresh}>Tentar novamente</button>
              </div>
            ) : summary ? (
                <section className="quick-minimum" aria-label="Pedido mínimo" data-reached={summary.minimumReached && summary.packageReady}>
                  <div>
                    <span>{siteConfig.wholesale.minimumOrderTitle}</span>
                    <strong>{money(summary.minimumOrderCents)}</strong>
                  </div>
                  <div className="minimum-order-meter" aria-hidden="true">
                    <span style={{ width: `${progress}%` }} />
                  </div>
                  <p aria-live="polite">{checkingAdd || loading ? "Conferindo pedido..." : summary.orderLimitNotice ? summary.orderLimitNotice
                    : issues.length && summary.minimumReached ? "Mínimo atingido. Revise os itens abaixo."
                    : summary.minimumReached
                    ? "Pedido mínimo para atacado atingido."
                    : `Faltam ${money(summary.remainingToMinimumCents)} para o pedido mínimo.`}</p>
                </section>
            ) : null}
            {drawerOpen && <div className={styles.switch}>
              <ContinuousSwitch saveCart={summary?.lines.length ? closeDrawer : undefined} />
            </div>}
            {drawerOpen && <CartEditor cart={cart} summary={summary} loading={loading} refresh={refresh} close={closeDrawer} suggestions={plans} />}
            {summary && <>
                {summary.minimumReached && summary.packageReady && !loading && <CartCompletionRecommendations
                  compact recommendations={summary.recommendations}
                  title={siteConfig.productConversion.completionReachedTitle}
                  body={siteConfig.productConversion.completionReachedBody}
                />}
                <section className="quick-summary" aria-label="Resumo do pedido">
                  {summary.orderLimitNotice ? <p role="status">{summary.orderLimitNotice}</p> : null}
                  {(!combinedFreightCopy || summary.discountCents > 0) && <div>
                    <span>Subtotal</span>
                    <strong>{money(summary.subtotalCents)}</strong>
                  </div>}
                  <div>
                    <span>{combinedFreightCopy ? "Total dos produtos" : "Total sem frete"}</span>
                    <strong>{money(summary.totalCents)}</strong>
                  </div>
                </section>
              </>
            }
            <div className={"delivery-note " + styles.help}>
              <p><CircleHelp size={15} aria-hidden /> {combinedFreightCopy ? "No carrinho, calcule o frete pelo CEP ou escolha a retirada." : "Frete à parte, após sua aprovação."}</p>
              <Link href="/entrega" onClick={closeDrawer}>Entrega e retirada</Link>
              {" · "}<Link href="/informacoes-da-loja" onClick={closeDrawer}>Dados da loja e pagamento</Link>
            </div>
          </div>

          <footer className="quick-drawer-footer">
            <Link className={styles.total} href="/carrinho" onClick={closeDrawer}
              aria-label="Ver pedido completo" aria-describedby="quick-order-total">
              <span>{combinedFreightCopy ? "Total dos produtos" : "Total sem frete"} <Info size={16} aria-hidden /></span>
              <strong id="quick-order-total">{summary && !loading && !checkingAdd ? money(summary.totalCents) : cart.length ? "—" : money(0)}</strong>
            </Link>
            {issues.length ? (
              <button type="button" className="button primary wide" onClick={() => {
                const panel = drawerRef.current?.querySelector<HTMLElement>("#quick-issues");
                panel?.focus({ preventScroll: true });
                panel?.scrollIntoView({ block: "start" });
              }}>
                {issues.length === 1 ? "Revisar 1 item" : `Revisar ${issues.length} itens`}
              </button>
            ) : combinedFreightCopy && hasValidLines && summary?.packageReady && !checkingAdd && !loading && summary.minimumReached ? (
              <Link className="button primary wide" href="/carrinho#rg-delivery-options" onClick={closeDrawer}>
                Escolher entrega ou retirada
              </Link>
            ) : plans.length > 0 ? (
              <button type="button" className="button primary wide" onClick={showSuggestions}>
                Ver sugestões para completar
              </button>
            ) : combinedFreightCopy && hasValidLines && summary?.packageReady && !checkingAdd && !loading ? (
              <Link className="button primary wide" href="/carrinho#rg-delivery-options" onClick={closeDrawer}>
                Consultar frete
              </Link>
            ) : hasValidLines ? (
              <CustomerCheckoutButton
                className="button primary wide"
                disabled={checkingAdd || loading || !summary?.minimumReached || !summary?.packageReady}
                onProceed={closeDrawer}
              >
                {checkingAdd || loading ? "Conferindo pedido..." : summary?.orderLimitNotice ? "Reduza a quantidade" : !summary?.packageReady ? "Ajuste o pedido" : summary.minimumReached ? "Continuar pedido" : "Complete o pedido mínimo"}
              </CustomerCheckoutButton>
            ) : (
              <span className="button primary wide disabled" aria-disabled="true">
                Continuar pedido
              </span>
            )}
            <div className={styles.shopLinks}>
              <button type="button" onClick={closeDrawer}><ChevronLeft size={16} aria-hidden />Continuar comprando</button>
              {summary && !loading && <CartInquiry lines={summary.lines} compact />}
            </div>
          </footer>
        </aside>
      </dialog>
    </>
  );
}
