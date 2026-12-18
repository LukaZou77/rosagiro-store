"use client";

import { useEffect, useRef, useState } from "react";
import { Copy, Link2, MessageCircle, Share2 } from "lucide-react";
import type { Product } from "@/lib/shopping-library";
import { getQuotes, url } from "@/lib/shopping-library-client";
import { OptimizedProductImage } from "./OptimizedProductImage";
import s from "./ShoppingLibrary.module.css";

type Feedback = { message: string; manual?: string };

export function useCopyText() {
  const [feedback, setFeedback] = useState<Feedback>({ message: "" });
  const sequence = useRef(0);
  async function copy(value: string, success: string) {
    const current = ++sequence.current;
    try {
      await navigator.clipboard.writeText(value);
      if (sequence.current === current) setFeedback({ message: success });
    } catch {
      if (sequence.current === current) setFeedback({ message: "Selecione e copie o texto abaixo.", manual: value });
    }
  }
  return { feedback, copy, setFeedback };
}

export function CopyFeedback({ feedback }: { feedback: Feedback }) {
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (feedback.manual) {
      field.current?.focus();
      field.current?.select();
    }
  }, [feedback]);
  return <>
    <div className={s.copyStatus} role="status">{feedback.message}</div>
    {feedback.manual && <textarea aria-label="Texto para copiar" className={s.copyFallback} ref={field}
      rows={feedback.manual.includes("\n") ? 5 : 2} readOnly value={feedback.manual} onFocus={e => e.currentTarget.select()}/>}
  </>;
}

export function ProductShare({ item }: { item: Product }) {
  const { feedback, copy, setFeedback } = useCopyText();
  const [image, setImage] = useState<{ slug: string; src: string }>();
  const link = new URL(url(item), location.origin).href;
  const text = "Olha este produto da RosaGiro!\n" + item.name;
  const message = text + "\n" + link;
  const { slug } = item;
  useEffect(() => {
    const ctrl = new AbortController();
    // The public thumbnail is optional. Never gate sharing on the quote request.
    getQuotes([{ slug }], ctrl.signal).then(([quote]) => {
      if (!ctrl.signal.aborted && quote?.slug === slug && quote.photo) setImage({ slug, src: quote.photo });
    }).catch(() => {});
    return () => ctrl.abort();
  }, [slug]);

  async function share() {
    setFeedback({ message: "" });
    try { await navigator.share({ title: item.name, text, url: link }); }
    catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) {
        setFeedback({ message: "Não foi possível compartilhar. Copie a mensagem ou o link." });
      }
    }
  }

  return <>
    <div className={s.shareItem}>
      {image?.slug === slug && <OptimizedProductImage src={image.src} width={58} height={58} sizes="58px" alt=""/>}
      <strong>{item.name}</strong>
    </div>
    <div className={s.sharePreview}>
      <b><MessageCircle size={17} aria-hidden/>Prévia do WhatsApp</b>
      <div>{message}</div>
      <small>Nada será enviado automaticamente.</small>
    </div>
    <div className={s.shareActions}>
      <button className={s.primary} onClick={() => copy(message, "Mensagem copiada.")}><Copy size={17}/>Copiar mensagem</button>
      <button onClick={() => copy(link, "Link copiado.")}><Link2 size={17}/>Copiar link</button>
      {typeof navigator.share === "function" && <button onClick={share}><Share2 size={17}/>Compartilhar</button>}
    </div>
    <CopyFeedback feedback={feedback}/>
  </>;
}
