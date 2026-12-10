"use client";

import { useId, useRef, useState } from "react";
import { Copy } from "lucide-react";

export function CopyOrderNumber({ orderNumber }: { orderNumber: string }) {
  const fieldId = useId();
  const field = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState("");

  async function copyNumber() {
    try {
      await navigator.clipboard.writeText(orderNumber);
      setMessage("Número do pedido copiado.");
    } catch {
      field.current?.focus();
      field.current?.select();
      setMessage("Use a opção de copiar do seu aparelho para salvar o número selecionado.");
    }
  }

  return (
    <div className="order-number-block">
      <label htmlFor={fieldId}>Número do pedido</label>
      <div className="order-number-actions">
        <input id={fieldId} ref={field} type="text" value={orderNumber} readOnly spellCheck={false} />
        <button className="button secondary" type="button" onClick={copyNumber}>
          <Copy aria-hidden="true" size={16} />
          Copiar número do pedido
        </button>
      </div>
      <p className="order-number-feedback" role="status">{message}</p>
    </div>
  );
}
