"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { WhatsAppLink } from "@/components/WhatsAppLink";
import { PAYMENT_CONTINUATION_SECONDS } from "@/lib/payments";
import { orderTrackingPath } from "@/lib/site-config";
import styles from "./MercadoPagoPaymentRecovery.module.css";

const statusCopy = {
  unknown: ["Status do pagamento a confirmar", "Toque em “Verificar pagamento” para consultar o Mercado Pago antes de continuar."],
  checking: ["Verificando pagamento…", "Aguarde a resposta do Mercado Pago."],
  paid: ["Pagamento confirmado", "Recebemos o pagamento deste pedido."],
  processing: ["Pagamento em processamento", "O Mercado Pago está analisando o pagamento. Volte mais tarde para verificar de novo."],
  available: ["Pagamento disponível", "Escolha como pagar no Mercado Pago. Para Pix, use o código gerado lá. Se já houve débito, não pague de novo e fale conosco."],
  expired: ["Verificação de pagamento expirada", "Verifique o pagamento novamente para continuar neste pedido."],
  review: ["Pagamento precisa de conferência", "Fale com o atendimento antes de tentar pagar novamente."],
  canceled: ["Pedido cancelado", "O pagamento está indisponível para este pedido."],
  access: ["O acesso ao pedido precisa ser confirmado", "Use o WhatsApp informado na compra para recuperar o acesso."],
  error: ["Não foi possível verificar o pagamento agora", "Tente novamente em instantes ou fale com o atendimento."]
} as const;

type VerificationResult = "paid" | "processing" | "available" | "review" | "canceled" | "expired";
type Status = keyof typeof statusCopy;
type Verification = { status: "available"; paymentHoldVersion: number; expiresAt: number }
  | { status: Exclude<Status, "available">; paymentHoldVersion: number };

function isVerificationResult(value: unknown): value is VerificationResult {
  return value === "paid" || value === "processing" || value === "available" || value === "review" || value === "canceled" || value === "expired";
}

export function MercadoPagoPaymentRecovery({
  orderNumber,
  supportHref,
  initialStatus = "unknown",
  paymentHoldVersion = 0,
  refreshOrderOnFinalState = false
}: {
  orderNumber: string;
  supportHref: string;
  initialStatus?: "unknown" | "processing" | "review";
  paymentHoldVersion?: number;
  refreshOrderOnFinalState?: boolean;
}) {
  const router = useRouter();
  const requestRef = useRef<AbortController | null>(null);
  const [verification, setVerification] = useState<Verification | null>(null);
  const staleVerification = verification && verification.paymentHoldVersion !== paymentHoldVersion &&
    (verification.status === "paid" || verification.status === "available" || verification.status === "expired");
  const currentStatus = staleVerification ? initialStatus : verification?.status ?? initialStatus;
  const [heading, description] = statusCopy[currentStatus];
  const terminal = currentStatus === "paid" || currentStatus === "canceled";
  const checking = currentStatus === "checking";
  const needsSupport = currentStatus === "review" || currentStatus === "error";
  const paymentHref = `/pedido/${encodeURIComponent(orderNumber)}/pagamento`;

  useEffect(() => {
    return () => {
      const request = requestRef.current;
      requestRef.current = null;
      request?.abort();
    };
  }, []);

  useEffect(() => {
    if (currentStatus !== "available" || verification?.status !== "available") return;
    const { expiresAt, paymentHoldVersion } = verification;

    function expireAvailability() {
      setVerification((current) => current === verification ? { status: "expired", paymentHoldVersion } : current);
    }

    function refreshAvailability() {
      if (Date.now() >= expiresAt) expireAvailability();
    }

    function refreshOnRestore(event: PageTransitionEvent) {
      if (event.persisted) {
        setVerification((current) => current === verification ? null : current);
      } else {
        refreshAvailability();
      }
    }

    const timeout = window.setTimeout(expireAvailability, Math.max(0, expiresAt - Date.now()));
    window.addEventListener("focus", refreshAvailability);
    window.addEventListener("pageshow", refreshOnRestore);
    document.addEventListener("visibilitychange", refreshAvailability);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener("focus", refreshAvailability);
      window.removeEventListener("pageshow", refreshOnRestore);
      document.removeEventListener("visibilitychange", refreshAvailability);
    };
  }, [currentStatus, verification]);

  async function verifyPayment() {
    if (requestRef.current) return;
    // A later checkout hold can invalidate approvals from a request already in flight.
    const setStatus = (status: Exclude<Status, "available">) => setVerification({ status, paymentHoldVersion });
    // The server issues the grant during this request. Starting the local timer here
    // lets the UI expire conservatively without comparing browser and server clocks.
    const expiresAt = Date.now() + PAYMENT_CONTINUATION_SECONDS * 1000;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 36_000);
    requestRef.current = controller;
    setStatus("checking");

    try {
      const response = await fetch(`${paymentHref}/verificar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
        cache: "no-store",
        credentials: "same-origin",
        redirect: "error",
        signal: controller.signal
      });
      if (!response.ok) {
        if (requestRef.current === controller) {
          setStatus(response.status === 403 || response.status === 404 ? "access" : "error");
        }
        return;
      }

      const data: { state?: unknown } | null = await response.json();
      if (requestRef.current !== controller) return;
      if (!isVerificationResult(data?.state)) {
        setStatus("error");
        return;
      }
      if (data.state === "available" && Date.now() < expiresAt) {
        setVerification({ status: "available", paymentHoldVersion, expiresAt });
      } else {
        setStatus(data.state === "available" ? "expired" : data.state);
      }
      if (refreshOrderOnFinalState && (data.state === "paid" || data.state === "canceled")) router.refresh();
    } catch {
      if (requestRef.current === controller) setStatus("error");
    } finally {
      window.clearTimeout(timeout);
      if (requestRef.current === controller) requestRef.current = null;
    }
  }

  return (
    <section className={styles.card} aria-label="Pagamento pelo Mercado Pago">
      <span className={styles.provider}>Mercado Pago</span>
      <div className={styles.status} role="status">
        <strong>{heading}</strong>
        <p>{description}</p>
      </div>
      {terminal ? null : (
        <div className={styles.actions}>
          <button
            type="button"
            className={`button ${currentStatus === "available" || currentStatus === "access" ? "secondary" : "primary"}`}
            aria-disabled={checking}
            onClick={() => void verifyPayment()}
          >
            {checking ? "Verificando…" : "Verificar pagamento"}
          </button>
          {currentStatus === "available" && verification?.status === "available" ? (
            <a
              className="button primary"
              href={paymentHref}
              onClick={(event) => {
                if (Date.now() < verification.expiresAt) return;
                event.preventDefault();
                setVerification({ status: "expired", paymentHoldVersion });
              }}
            >
              Continuar pagamento no Mercado Pago
            </a>
          ) : null}
          {currentStatus === "access" ? (
            <Link className="button primary" href={`${orderTrackingPath}?pedido=${encodeURIComponent(orderNumber)}`} prefetch={false}>Acompanhar pedido</Link>
          ) : null}
          {needsSupport ? (
            <WhatsAppLink className="button whatsapp" href={supportHref}>Conferir pagamento pelo WhatsApp</WhatsAppLink>
          ) : null}
        </div>
      )}
    </section>
  );
}
