"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function SimulatePaymentButton({ orderNumber, jtLocal = false }: { orderNumber: string; jtLocal?: boolean }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [uncertain, setUncertain] = useState(false);

  async function pay() {
    if (jtLocal && (loading || uncertain)) return;
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/orders/${orderNumber}/simulate-payment`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
        ...(jtLocal ? { signal: AbortSignal.timeout(15_000) } : {})
      });
      const result = (await response.json()) as { ok?: boolean; error?: string };
      if (jtLocal && (!response.ok || result.ok !== true)) {
        setUncertain(true);
        return;
      }
      if (!jtLocal) setLoading(false);
      if (!response.ok || !result.ok) {
        setError(result.error || "Não foi possível confirmar o pagamento.");
        return;
      }
      router.push(`/pedido/${orderNumber}`);
    } catch (cause) {
      if (!jtLocal) throw cause;
      setUncertain(true);
    }
  }

  if (uncertain) return <>
    <p role="alert">Não foi possível confirmar o resultado. Confira o status antes de tentar novamente.</p>
    <a className="button primary" href={`/pagamento-simulado/${orderNumber}`}>Verificar pagamento</a>
  </>;

  return (
    <>
      <button className="button primary" type="button" onClick={pay} disabled={loading}>
        {loading ? "Simulando..." : "Simular pagamento"}
      </button>
      {error ? <p className="form-error">{error}</p> : null}
    </>
  );
}
