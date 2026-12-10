"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { WhatsAppLink } from "@/components/WhatsAppLink";
import { orderTrackingPath } from "@/lib/site-config";
import styles from "./MercadoPagoPaymentRecovery.module.css";

const statusCopy = {
  unknown: ["Status do pagamento a confirmar", "Confira o status deste pedido antes de pagar."],
  checking: ["Verificando pagamento…", "Aguarde a resposta do Mercado Pago."],
  paid: ["Pagamento confirmado", "Recebemos o pagamento deste pedido."],
  processing: ["Pagamento em processamento", "O Mercado Pago está analisando o pagamento. Volte mais tarde para verificar de novo."],
  available: ["Pagamento disponível", "Você pode continuar com o pagamento deste pedido."],
  review: ["Pagamento precisa de conferência", "Fale com o atendimento antes de tentar pagar novamente."],
  canceled: ["Pedido cancelado", "O pagamento está indisponível para este pedido."],
  access: ["O acesso ao pedido precisa ser confirmado", "Use o WhatsApp informado na compra para recuperar o acesso."],
  error: ["Não foi possível verificar o pagamento agora", "Tente novamente em instantes ou fale com o atendimento."]
} as const;

type VerificationResult = "paid" | "processing" | "available" | "review" | "canceled";
type Status = keyof typeof statusCopy;

function isVerificationResult(value: unknown): value is VerificationResult {
  return value === "paid" || value === "processing" || value === "available" || value === "review" || value === "canceled";
}

export function MercadoPagoPaymentRecovery({
  orderNumber,
  supportHref,
  initialStatus = "unknown",
  reviewVersion = 0,
  refreshOrderOnFinalState = false
}: {
  orderNumber: string;
  supportHref: string;
  initialStatus?: "unknown" | "processing" | "review";
  reviewVersion?: number;
  refreshOrderOnFinalState?: boolean;
}) {
  const router = useRouter();
  const requestRef = useRef<AbortController | null>(null);
  const [verification, setVerification] = useState<{ status: Status; reviewVersion: number } | null>(null);
  const staleApproval = verification && verification.reviewVersion !== reviewVersion &&
    (verification.status === "paid" || verification.status === "available");
  const currentStatus = staleApproval ? initialStatus : verification?.status ?? initialStatus;
  const [heading, description] = statusCopy[currentStatus];
  const terminal = currentStatus === "paid" || currentStatus === "canceled";
  const checking = currentStatus === "checking";
  const needsSupport = currentStatus === "review" || currentStatus === "error";
  const paymentHref = `/pedido/${encodeURIComponent(orderNumber)}/pagamento`;

  useEffect(() => {
    function clearAvailableOnRestore(event: PageTransitionEvent) {
      if (event.persisted) setVerification((previous) => previous?.status === "available" ? null : previous);
    }

    window.addEventListener("pageshow", clearAvailableOnRestore);
    return () => {
      const request = requestRef.current;
      requestRef.current = null;
      request?.abort();
      window.removeEventListener("pageshow", clearAvailableOnRestore);
    };
  }, []);

  async function verifyPayment() {
    if (requestRef.current) return;
    // A later checkout review can invalidate approvals from a request already in flight.
    const setStatus = (status: Status) => setVerification({ status, reviewVersion });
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
      setStatus(data.state);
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
          {currentStatus === "available" ? (
            <a className="button primary" href={paymentHref}>Continuar pagamento no Mercado Pago</a>
          ) : null}
          {currentStatus === "access" ? (
            <Link className="button primary" href={orderTrackingPath} prefetch={false}>Acompanhar pedido</Link>
          ) : null}
          {needsSupport ? (
            <WhatsAppLink className="button whatsapp" href={supportHref}>Conferir pagamento pelo WhatsApp</WhatsAppLink>
          ) : null}
        </div>
      )}
    </section>
  );
}
