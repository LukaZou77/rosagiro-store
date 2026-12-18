"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Check, Copy, ExternalLink, MessageCircle, X } from "lucide-react";
import { inquiryDelivery, type Inquiry } from "./inquiry";
import { WhatsAppLink } from "./WhatsAppLink";
import { closeStoreDialog, trapStoreDialogFocus } from "./storeDialog";
import s from "./InquiryDialog.module.css";

export function InquiryDialog({ inquiry, opener, onDismiss }: {
  inquiry: Inquiry; opener: HTMLElement; onDismiss: () => void;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const text = useRef<HTMLTextAreaElement>(null);
  const [preview, setPreview] = useState(!inquiry.items);
  const [body, setBody] = useState(inquiry.message);
  const [question, setQuestion] = useState("");
  const [copied, setCopied] = useState("");
  const [manual, setManual] = useState(false);
  const message = body + (question.trim() ? "\n\n" + question.trim() : "");
  const { href, long } = inquiryDelivery(inquiry.base, message);
  const canCopy = !!message.trim();
  const done = canCopy && copied === message;
  const close = () => { closeStoreDialog(dialog.current, opener); onDismiss(); };

  useLayoutEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
  }, []);

  useEffect(() => {
    if (!manual) return;
    text.current?.focus();
    text.current?.select();
  }, [manual]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(message);
      setManual(false);
    } catch {
      setPreview(true);
      setManual(true);
      if (preview) { text.current?.focus(); text.current?.select(); }
    }
  }
  return <dialog className={s.dialog} aria-labelledby={id} ref={dialog}
    onCancel={e => { e.preventDefault(); e.stopPropagation(); close(); }}
    onClick={e => { if (e.target === e.currentTarget) close(); }}
    onKeyDown={e => { e.stopPropagation(); trapStoreDialogFocus(e); }}>
    <div>
      <header><h2 id={id}>Consulta pelo WhatsApp</h2>
        <button className={s.close} type="button" onClick={close} aria-label="Fechar"><X size={19} aria-hidden /></button>
      </header>
      <div className={s.content}>
        <div className={s.summary}>
          <div><b>{inquiry.title}</b>{inquiry.detail && <span>{inquiry.detail}</span>}</div>
          {inquiry.total && <strong>{inquiry.total}</strong>}
        </div>
        {inquiry.items && !preview && <ol aria-label="Produtos da consulta" tabIndex={0}>
          {inquiry.items.map((item, i) => <li key={i}><b>{item.title}</b><span>{item.detail}</span>
            {item.cost && <strong>{item.cost}</strong>}</li>)}
        </ol>}
        <label htmlFor={id+"-text"}>{preview ? "Mensagem" : <>Sua pergunta <span>(opcional)</span></>}</label>
        <textarea ref={text} id={id+"-text"} rows={preview ? 7 : 2} autoComplete="off"
          placeholder={preview ? "Escreva sua mensagem" : "Posso retirar o pedido em São Paulo?"}
          value={preview ? message : question}
          onChange={event => {
            if (preview) { setBody(event.target.value); setQuestion(""); }
            else setQuestion(event.target.value);
            setManual(false); setCopied("");
          }} />
        {long && <p>Mensagem longa. Copie o texto e cole na conversa do WhatsApp.</p>}
        <div className={s.actions}>
          {inquiry.items && <button type="button" onClick={() => { setPreview(!preview); setManual(false); }}
            aria-expanded={preview} aria-controls={id+"-text"}>{preview ? "Ver itens" : "Ver prévia"}</button>}
          <button type="button" disabled={!canCopy} onClick={copy}>
            {done ? <Check size={17} aria-hidden/> : <Copy size={17} aria-hidden/>}Copiar mensagem
          </button>
        </div>
        <div role="status" className={s.feedback}>{manual ? "Selecione Copiar no seu dispositivo para copiar o texto." : done ? "Mensagem copiada." : ""}</div>
        {canCopy ? <WhatsAppLink href={href} className={s.open}><MessageCircle size={18} aria-hidden/>Abrir WhatsApp<ExternalLink size={15} aria-hidden/></WhatsAppLink>
          : <button className={s.open} type="button" disabled>Abrir WhatsApp</button>}
        <p>Você decide se quer enviar a mensagem no WhatsApp.</p>
      </div>
    </div>
  </dialog>;
}
