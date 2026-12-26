"use client";

import { useId, useRef, useState } from "react";
import { Copy } from "lucide-react";

export function CopyOrderNumber({ orderNumber, tracking = false }: { orderNumber: string; tracking?: boolean }) {
  const fieldId = useId();
  const field = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState("");

  async function copyNumber() {
    try {
      await navigator.clipboard.writeText(orderNumber);
      setMessage(tracking ? "Código de rastreio copiado." : "Número do pedido copiado.");
    } catch {
      field.current?.focus();
      field.current?.select();
      setMessage("Use a opção de copiar do seu aparelho para salvar o número selecionado.");
    }
  }

  return (
    <div className="order-number-block">
      <label htmlFor={fieldId}>{tracking ? "Código de rastreio" : "Número do pedido"}</label>
      <div className="order-number-actions">
        <input id={fieldId} ref={field} type="text" value={orderNumber} readOnly spellCheck={false} />
        <button className="button secondary" type="button" onClick={copyNumber}>
          <Copy aria-hidden="true" size={16} />
          {tracking ? "Copiar código" : "Copiar número do pedido"}
        </button>
      </div>
      <p className="order-number-feedback" role="status">{message}</p>
    </div>
  );
}
