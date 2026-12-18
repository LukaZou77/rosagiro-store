"use client";

import { useId, useRef, useState } from "react";
import { MessageCircle } from "lucide-react";
import type { CartSummaryLine } from "@/lib/cart-summary";
import { buildWhatsAppBaseHref } from "@/lib/whatsapp";
import { siteConfig } from "@/lib/site-config";
import { useWhatsAppPhone } from "./WhatsAppProvider";
import { WhatsAppLink } from "./WhatsAppLink";
import { closeStoreDialog, trapStoreDialogFocus } from "./storeDialog";
import { inquiryText } from "./CartEditing";
import styles from "./CartEditor.module.css";

export function CartInquiry({ lines, single = false, compact = false }: { lines: CartSummaryLine[]; single?: boolean; compact?: boolean }) {
  const heading = useId();
  const phone = useWhatsAppPhone();
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const text = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState("");
  const [note, setNote] = useState("");
  const close = () => closeStoreDialog(dialog.current, trigger.current);
  const base = buildWhatsAppBaseHref(phone);
  const href = base + "?text=" + encodeURIComponent(draft);
  const long = href.length > 2000;
  async function copy() {
    try {
      await navigator.clipboard.writeText(draft);
      setNote("Mensagem copiada.");
    } catch {
      text.current?.focus();
      text.current?.select();
      setNote("Selecione Copiar no seu dispositivo para copiar o texto.");
    }
  }
  return <>
    <button ref={trigger} type="button" className={single || compact ? styles.ask : "button secondary wide " + styles.ask}
      aria-haspopup="dialog" aria-label={single ? "Consultar " + lines[0].name + " no WhatsApp" : compact ? "Consultar pedido no WhatsApp" : undefined}
      onClick={() => {
        setDraft(inquiryText(lines));
        setNote("");
        dialog.current?.showModal();
      }}>
      <MessageCircle size={16} aria-hidden />{single ? "Consultar" : compact ? "Consultar pedido" : siteConfig.whatsapp.cartCta}
    </button>
    <dialog ref={dialog} className={styles.dialog} aria-labelledby={heading}
      onClose={() => { setDraft(""); setNote(""); }}
      onCancel={event => { event.preventDefault(); event.stopPropagation(); close(); }}
      onClick={event => { if (event.target === event.currentTarget) close(); }}
      onKeyDown={event => { event.stopPropagation(); trapStoreDialogFocus(event); }}>
      <div>
        <div className={styles.bar}>
          <h3 id={heading}>Consulta pelo WhatsApp</h3>
          <button type="button" onClick={close}>Fechar</button>
        </div>
        <p>Confira e edite a mensagem. Você decide quando enviar no WhatsApp.</p>
        <textarea aria-label="Mensagem para a RosaGiro" ref={text} value={draft}
          onChange={event => { setDraft(event.target.value); setNote(""); }} />
        {long && <p>A mensagem é longa. Copie o texto e cole na conversa.</p>}
        <div role="status">{note}</div>
        <button type="button" className="button secondary wide" disabled={!draft.trim()} onClick={copy}>Copiar mensagem</button>
        {draft.trim() && <WhatsAppLink href={long ? base : href} className="button primary wide">Abrir WhatsApp</WhatsAppLink>}
      </div>
    </dialog>
  </>;
}
