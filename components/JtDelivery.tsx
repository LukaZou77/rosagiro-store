"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type RefObject } from "react";
import type { EarlyQuote } from "@/lib/early-cart";
import { createPortal } from "react-dom";
import { MapPin, MessageCircle, Truck } from "lucide-react";
import type { CartSummaryLine } from "@/lib/cart-summary";
import { cepDigits, formatCep } from "@/lib/cep";
import { money } from "@/lib/money";
import { postStoreJson } from "@/lib/store-request";
import { jtQuoteCurrent, jtQuoteDeadline } from "@/lib/jt-rate-validity";
import type { ReviewedFreight } from "@/lib/freight-policy";
import { buildWhatsAppBaseHref } from "@/lib/whatsapp";
import { useWhatsAppPhone } from "./WhatsAppProvider";
import { useShopScope } from "./ShopScope";
import { InquiryDialog } from "./InquiryDialog";
import { deliveryInquiry, readDeliveryQuote } from "./JtDeliveryReview";
import styles from "./JtDelivery.module.css";

const cepKey = "rg:jt:delivery-cep";

export function savedDeliveryCep() {
  try {
    const value = sessionStorage.getItem(cepKey) || "";
    return /^\d{8}$/.test(value) ? formatCep(value) : "";
  } catch { return ""; }
}

type Cart = {slug: string; quantity: number}[];
type QuoteState = { request: object; quote: ReviewedFreight | null; started: number };

// Only the CEP is remembered in this tab. The amount is always read from the
// server for the current cart, and is checked again by the order transaction.
export function useJtRate(enabled: boolean, cep: string, cart: Cart, subtotal: number,
  firstQuoteRef?: RefObject<EarlyQuote | null>, proposalToken?: string) {
  const [reply, setReply] = useState<QuoteState | null>(null);
  const sentAttempt = useRef(0);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt(n => n + 1), []);
  const digits = cepDigits(cep);
  const items = JSON.stringify(cart);
  const request = useMemo(() => enabled && digits.length === 8 && subtotal > 0
    ? { digits, items, subtotal, attempt, proposalToken } : null, [enabled, digits, items, subtotal, attempt, proposalToken]);
  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    const { digits, items, subtotal } = request;
    // After rejection, bypass both the display index and any combined summary.
    // An interrupted checkout may temporarily disable this hook before retrying.
    const force = request.attempt !== sentAttempt.current;
    sentAttempt.current = request.attempt;
    const body = { cep: digits, items: JSON.parse(items), reviewedSubtotalCents: subtotal,
      ...(request.proposalToken ? { proposalToken: request.proposalToken } : {}),
      ...(force ? { forceRequote: true } : {}) };
    const take = force ? null : firstQuoteRef?.current;
    if (firstQuoteRef) firstQuoteRef.current = null;
    const early = take?.(JSON.stringify(body), controller.signal);
    const started = early?.started ?? Date.now();
    let clock: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;
    const check = () => {
      if (disposed) return;
      clearTimeout(clock);
      const now = Date.now();
      if (!jtQuoteCurrent(started, now)) {
        controller.abort();
        if (firstQuoteRef) firstQuoteRef.current = null;
        setReply(null);
        if (!document.hidden) {
          disposed = true;
          retry();
        }
        return;
      }
      clock = setTimeout(check, jtQuoteDeadline(started) - now);
    };
    clock = setTimeout(check, Math.max(1, jtQuoteDeadline(started) - Date.now()));
    document.addEventListener("visibilitychange", check);
    window.addEventListener("pageshow", check);
    window.addEventListener("focus", check);
    const show = (quote: ReviewedFreight | null) => {
      if (controller.signal.aborted) return;
      if (!jtQuoteCurrent(started, Date.now())) return check();
      setReply({ request, quote, started });
    };
    if (!request.proposalToken) {
      try { sessionStorage.setItem(cepKey, digits); } catch { /* Storage is optional. */ }
    }
    const response = early?.pending ??
      postStoreJson<unknown>("/api/shipping/quote", body, controller.signal);
    void response
      .then(({ok, data}) => show(ok ? readDeliveryQuote(data, digits, subtotal) : null))
      .catch(() => show(null));
    return () => {
      disposed = true;
      controller.abort();
      clearTimeout(clock);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("pageshow", check);
      window.removeEventListener("focus", check);
    };
  }, [request, firstQuoteRef, retry]);
  const quote = request && reply?.request === request ? reply.quote : null;
  const loading = !!request && request !== reply?.request;
  function validForSubmission() {
    return !!quote && !!reply && jtQuoteCurrent(reply.started, Date.now());
  }
  return { quote, loading, manual: !!request && !loading && !quote, retry, digits, validForSubmission };
}

export function useDeliveryCep(onRestore?: (cep: string) => void, remember = true) {
  const [cep, setCep] = useState("");
  const edited = useRef(false);
  useEffect(() => {
    if (!remember) return;
    const restored = (event: PageTransitionEvent) => {
      if (!event.persisted || onRestore) return;
      setCep(savedDeliveryCep());
    };
    window.addEventListener("pageshow", restored);
    const saved = savedDeliveryCep();
    const timer = window.setTimeout(() => {
      if (!saved || edited.current) return;
      if (onRestore) onRestore(saved);
      else setCep(current => current || saved);
    }, 0);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pageshow", restored);
    };
  }, [onRestore, remember]);
  const update = useCallback((value: string) => {
    edited.current = true;
    setCep(formatCep(value));
    if (!remember) return;
    const digits = cepDigits(value);
    try {
      if (digits.length === 8) sessionStorage.setItem(cepKey, digits);
      else sessionStorage.removeItem(cepKey);
    } catch { /* Optional. */ }
  }, [remember]);
  return { cep, update };
}

export function JtDeliverySupport({ cep, lines, className }: {
  cep: string;
  lines: CartSummaryLine[];
  className?: string;
}) {
  const phone = useWhatsAppPhone();
  const scope = useShopScope();
  const id = useId();
  const [visit, setVisit] = useState<{ opener: HTMLElement; scope: string | null; lines: CartSummaryLine[]; cep: string } | null>(null);
  const active = visit && visit.scope === scope && visit.lines === lines && visit.cep === cep;
  if (visit && !active) setVisit(null);
  return <>
    <a className={className} href={"#" + id} aria-haspopup="dialog" data-delivery-help=""
      onClick={event => {
        event.preventDefault();
        setVisit({ opener: event.currentTarget, scope, lines, cep });
      }}>
      <MessageCircle size={16} aria-hidden="true" />Consultar no WhatsApp
    </a>
    {active && createPortal(<div id={id}>
      <InquiryDialog inquiry={deliveryInquiry(buildWhatsAppBaseHref(phone), cep, lines)}
        opener={visit.opener} onDismiss={() => setVisit(null)} />
    </div>, document.body)}
  </>;
}

export function JtDelivery({rate, input, lines, onRetry}: {
  rate: ReturnType<typeof useJtRate>;
  input?: ReturnType<typeof useDeliveryCep>;
  lines: CartSummaryLine[];
  onRetry: () => void;
}) {
  const {quote, loading, manual} = rate;
  const replyId = useId();
  return <section className={styles.delivery} id={input ? "frete" : undefined} aria-label="Entrega por CEP">
    {input && <label className={styles.label}>
      CEP de entrega
      <span className={styles.field}>
        <MapPin aria-hidden="true" size={18} />
        <input id="rg-delivery-cep" name="postal-code" aria-describedby={replyId} autoComplete="postal-code" inputMode="numeric" placeholder="00000-000"
          value={input.cep} maxLength={9} onChange={e=>input.update(e.currentTarget.value)} />
      </span>
    </label>}
    <span id={replyId} aria-live="polite" aria-atomic="true" className={styles.reply}>
      {quote ? <span className={styles.ready}>
        <Truck size={20} aria-hidden="true" />
        <span><strong>J&amp;T Express</strong>
          <small>Previsão de {quote.prazoDias} {quote.prazoDias === 1 ? "dia" : "dias"} após o envio</small>
        </span>
        <strong>{money(quote.freteCentavos)}</strong>
      </span> : manual ? <span className={styles.review}>
        Confirme o frete e o prazo com o atendimento antes de pagar.
        <span><JtDeliverySupport cep={rate.digits} lines={lines} />
        <button type="button" onClick={onRetry}>Tentar de novo</button></span>
      </span> : loading ? "Calculando o frete…" : input ? "Informe o CEP para ver o frete e o prazo." : "Informe os 8 dígitos do CEP."}
    </span>
  </section>;
}
