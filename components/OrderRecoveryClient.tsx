"use client";

import { useEffect, useState, type FormEvent, type MouseEvent } from "react";
import type { RecoveryResponse, RecoveryState } from "@/lib/order-recovery-core";
import { trackShoppingStage } from "@/lib/shopping-journey-client";
import styles from "./OrderRecoveryClient.module.css";

const endpoint = "/api/pedidos/recuperar";
const requestError = "Não foi possível consultar agora. Tente novamente.";
const expiredNotice = "Essa verificação expirou. Informe seu WhatsApp para gerar outro código.";

type PendingRecoveryScreen = Extract<RecoveryState, { state: "pending" }> & { linkDeadline: number | null };
type RecoveryScreen = Exclude<RecoveryState, { state: "pending" }> | PendingRecoveryScreen;

class RecoveryRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function recoveryRequest<T>(body: object, signal?: AbortSignal) {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal
  }).catch(() => {
    throw new Error(requestError);
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    throw new RecoveryRequestError(typeof result?.error === "string" ? result.error : requestError, response.status);
  }
  return { data: result as T, responseDate: response.headers.get("Date") };
}

async function requestRecoveryScreen(body: object, signal?: AbortSignal): Promise<RecoveryScreen | null> {
  const { data, responseDate } = await recoveryRequest<RecoveryResponse>(body, signal);
  if ("orderHref" in data) {
    if (!signal?.aborted) {
      trackShoppingStage("recovered_order_open");
      window.location.replace(data.orderHref);
    }
    return null;
  }
  if (data.state !== "pending") return data;
  const remainingMs = Date.parse(data.expiresAt) - Date.parse(responseDate ?? "");
  const linkDeadline = Number.isFinite(remainingMs) ? Date.now() + Math.max(0, remainingMs) : null;
  return { ...data, linkDeadline };
}

const dateFormat = new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium", timeZone: "America/Sao_Paulo" });

export function OrderRecoveryClient({ available, orderNumber }: { available: boolean; orderNumber?: string }) {
  const [screen, setScreen] = useState<RecoveryScreen>({ state: "idle" });
  const [phone, setPhone] = useState("");
  const [restoring, setRestoring] = useState(available);
  const [busy, setBusy] = useState(false);
  const [useDifferentNumber, setUseDifferentNumber] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [expiredDeadline, setExpiredDeadline] = useState<number | null>(null);
  const pendingDeadline = screen.state === "pending" ? screen.linkDeadline : null;
  const pendingCodeExpired = pendingDeadline !== null && expiredDeadline === pendingDeadline;

  useEffect(() => {
    if (!available) return;
    const controller = new AbortController();
    void requestRecoveryScreen({ action: "consultar", orderNumber }, controller.signal)
      .then((next) => {
        if (!next || controller.signal.aborted) return;
        setScreen(next);
        setRestoring(false);
      })
      .catch((failure: unknown) => {
        if (controller.signal.aborted) return;
        setError(failure instanceof Error ? failure.message : requestError);
        setRestoring(false);
      });
    return () => controller.abort();
  }, [available, orderNumber]);

  useEffect(() => {
    if (pendingDeadline === null) return;
    const markExpired = () => {
      if (Date.now() >= pendingDeadline) setExpiredDeadline(pendingDeadline);
    };
    const timeout = window.setTimeout(markExpired, Math.max(0, pendingDeadline - Date.now()));
    window.addEventListener("focus", markExpired);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener("focus", markExpired);
    };
  }, [pendingDeadline]);

  async function perform(action: () => Promise<void>) {
    setBusy(true);
    setNotice("");
    setError("");
    try {
      await action();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : requestError);
    } finally {
      setBusy(false);
    }
  }

  function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void perform(async () => {
      const next = await requestRecoveryScreen({ action: "iniciar", whatsapp: phone });
      if (!next) return;
      trackShoppingStage("recovery_requested");
      setScreen(next);
      setUseDifferentNumber(false);
    });
  }

  function check(cursor?: string) {
    void perform(async () => {
      const next = await requestRecoveryScreen({ action: "consultar", cursor, orderNumber: cursor ? undefined : orderNumber });
      if (!next) return;
      if (cursor && next.state === "verified") {
        setScreen((previous) => previous.state === "verified"
          ? { ...next, orders: [...previous.orders, ...next.orders] }
          : next);
        return;
      }
      setScreen(next);
      if (next.state === "pending") {
        setNotice("Ainda não conseguimos confirmar seu número. Confira se enviou a mensagem mais recente pelo WhatsApp usado na compra e toque em “Já enviei” novamente.");
      } else if (next.state === "idle") {
        setNotice(expiredNotice);
      }
    });
  }

  function openOrder(orderNumber: string) {
    void perform(async () => {
      try {
        const { data: { orderHref } } = await recoveryRequest<{ orderHref: string }>({ action: "abrir", orderNumber });
        trackShoppingStage("recovered_order_open");
        window.location.assign(orderHref);
      } catch (failure) {
        if (!(failure instanceof RecoveryRequestError) || failure.status !== 403) throw failure;
        const next = await requestRecoveryScreen({ action: "consultar" });
        if (!next) return;
        if (next.state === "verified") throw failure;
        setScreen(next);
        if (next.state === "idle") setNotice(expiredNotice);
      }
    });
  }

  function changeWhatsApp() {
    setPhone("");
    setUseDifferentNumber(true);
    setNotice("");
    setError("");
  }

  function checkWhatsAppLink(event: MouseEvent<HTMLAnchorElement>) {
    if (pendingDeadline === null || Date.now() < pendingDeadline) return;
    // A background tab may resume before its expiry timer runs.
    event.preventDefault();
    setExpiredDeadline(pendingDeadline);
    if (!busy) check();
  }

  if (!available) return <p role="status">O acompanhamento automático está indisponível no momento.</p>;
  if (restoring) return <p role="status">Carregando acompanhamento…</p>;

  return (
    <div className={styles.panel}>
      {error ? <p role="alert">{error}</p> : null}
      {notice ? <p role="status">{notice}</p> : null}
      {screen.state === "idle" || useDifferentNumber ? (
        <form className={styles.form} onSubmit={start}>
          <label htmlFor="recovery-whatsapp">WhatsApp do pedido</label>
          <input
            id="recovery-whatsapp"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="(11) 99999-9999"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            maxLength={32}
            required
          />
          <button className="button primary" type="submit" disabled={busy}>
            {busy ? "Preparando…" : "Confirmar meu WhatsApp"}
          </button>
        </form>
      ) : screen.state === "pending" ? (
        <div className={styles.stage}>
          <h2>{pendingCodeExpired ? "Código expirado" : "Envie a mensagem pelo WhatsApp"}</h2>
          {pendingCodeExpired ? (
            <p role="status">O prazo deste código terminou. Se já enviou a mensagem, confira seus pedidos abaixo.</p>
          ) : (
            <>
              <p>Envie a mensagem pronta pelo WhatsApp usado na compra. Volte a esta página e toque em “Já enviei, ver meus pedidos”.</p>
              <p>Esse código serve apenas para consultar pedidos e vale por 15 minutos. Não o use para pagar via Pix.</p>
            </>
          )}
          <div className={styles.actions}>
            {pendingCodeExpired ? null : (
              <a
                className="button whatsapp"
                data-order-recovery-proof=""
                href={screen.whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={checkWhatsAppLink}
                onAuxClick={checkWhatsAppLink}
              >
                Abrir WhatsApp
              </a>
            )}
            <button className="button primary" type="button" onClick={() => check()} disabled={busy}>
              {busy ? "Verificando…" : "Já enviei, ver meus pedidos"}
            </button>
          </div>
          <button className={styles.textButton} type="button" onClick={changeWhatsApp} disabled={busy}>
            Gerar novo código ou usar outro WhatsApp
          </button>
        </div>
      ) : (
        <div className={styles.stage}>
          <h2>Seus pedidos</h2>
          {orderNumber && screen.orders.length ? <p>Não foi possível localizar o pedido do link para este WhatsApp. Confira seus pedidos abaixo.</p> : null}
          {screen.orders.length ? (
            <ul className={styles.orders}>
              {screen.orders.map((order) => (
                <li key={order.orderNumber}>
                  <div>
                    <strong>{order.orderNumber}</strong>
                    <div>{dateFormat.format(new Date(order.createdAt))}</div>
                    {order.refundLabel && <small>{order.refundLabel}</small>}
                  </div>
                  <button className="button primary" type="button" onClick={() => openOrder(order.orderNumber)} disabled={busy} aria-label={"Ver pedido " + order.orderNumber}>
                    Ver pedido
                  </button>
                </li>
              ))}
            </ul>
          ) : <p>Nenhum pedido foi encontrado para este WhatsApp. Se usou outro número na compra, confirme esse número.</p>}
          {screen.nextCursor ? (
            <button className="button" type="button" onClick={() => check(screen.nextCursor ?? undefined)} disabled={busy}>
              Ver pedidos anteriores
            </button>
          ) : null}
          <button className={styles.textButton} type="button" onClick={changeWhatsApp} disabled={busy}>
            Usar outro WhatsApp
          </button>
        </div>
      )}
    </div>
  );
}
