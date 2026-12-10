"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { RecoveryState } from "@/lib/order-recovery-core";
import { trackShoppingStage } from "@/lib/shopping-journey-client";
import styles from "./OrderRecoveryClient.module.css";

const endpoint = "/api/pedidos/recuperar";

async function recoveryRequest<T>(body: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal
  });
  const result = await response.json();
  if (!response.ok) {
    throw new Error(result.error || "Não foi possível consultar agora. Tente novamente.");
  }
  return result as T;
}

const dateFormat = new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium", timeZone: "America/Sao_Paulo" });

export function OrderRecoveryClient({ available }: { available: boolean }) {
  const [screen, setScreen] = useState<RecoveryState>({ state: "idle" });
  const [phone, setPhone] = useState("");
  const [restoring, setRestoring] = useState(available);
  const [busy, setBusy] = useState(false);
  const [useDifferentNumber, setUseDifferentNumber] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!available) return;
    const controller = new AbortController();
    void recoveryRequest<RecoveryState>({ action: "consultar" }, controller.signal)
      .then(setScreen)
      .catch((failure: unknown) => {
        if (!controller.signal.aborted && failure instanceof Error) setError(failure.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setRestoring(false);
      });
    return () => controller.abort();
  }, [available]);

  async function perform(action: () => Promise<void>) {
    setBusy(true);
    setNotice("");
    setError("");
    try {
      await action();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Não foi possível consultar agora.");
    } finally {
      setBusy(false);
    }
  }

  function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void perform(async () => {
      const next = await recoveryRequest<RecoveryState>({ action: "iniciar", whatsapp: phone });
      trackShoppingStage("recovery_requested");
      setScreen(next);
      setUseDifferentNumber(false);
    });
  }

  function check(cursor?: string) {
    void perform(async () => {
      const next = await recoveryRequest<RecoveryState>({ action: "consultar", cursor });
      if (cursor && next.state === "verified") {
        setScreen((previous) => previous.state === "verified"
          ? { ...next, orders: [...previous.orders, ...next.orders] }
          : next);
        return;
      }
      setScreen(next);
      if (next.state === "pending") {
        setNotice("A mensagem ainda não chegou. Confira se você a enviou do WhatsApp informado acima e tente novamente.");
      } else if (next.state === "idle") {
        setNotice("Essa verificação expirou. Informe seu WhatsApp para gerar outro código.");
      }
    });
  }

  function openOrder(orderNumber: string) {
    void perform(async () => {
      const { orderHref } = await recoveryRequest<{ orderHref: string }>({ action: "abrir", orderNumber });
      trackShoppingStage("recovered_order_open");
      window.location.assign(orderHref);
    });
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
          <h2>Envie a mensagem pelo WhatsApp</h2>
          <p>Abra a conversa, envie a mensagem pronta sem alterar o código e volte para esta página. O código vale por 15 minutos.</p>
          <div className={styles.actions}>
            <a className="button whatsapp" data-order-recovery-proof="" href={screen.whatsappHref} target="_blank" rel="noopener noreferrer">
              Abrir WhatsApp
            </a>
            <button className="button primary" type="button" onClick={() => check()} disabled={busy}>
              {busy ? "Verificando…" : "Já enviei, ver meus pedidos"}
            </button>
          </div>
          <button className={styles.textButton} type="button" onClick={() => { setPhone(""); setUseDifferentNumber(true); }} disabled={busy}>
            Gerar novo código ou usar outro WhatsApp
          </button>
        </div>
      ) : (
        <div className={styles.stage}>
          <h2>Seus pedidos</h2>
          {screen.orders.length ? (
            <ul className={styles.orders}>
              {screen.orders.map((order) => (
                <li key={order.orderNumber}>
                  <div>
                    <strong>{order.orderNumber}</strong>
                    <div>{dateFormat.format(new Date(order.createdAt))}</div>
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
          <button className={styles.textButton} type="button" onClick={() => { setPhone(""); setUseDifferentNumber(true); }} disabled={busy}>
            Usar outro WhatsApp
          </button>
        </div>
      )}
    </div>
  );
}
