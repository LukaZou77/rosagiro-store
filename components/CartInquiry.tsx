"use client";

import { useState } from "react";
import { MessageCircle } from "lucide-react";
import type { CartSummaryLine } from "@/lib/cart-summary";
import { buildWhatsAppBaseHref } from "@/lib/whatsapp";
import { siteConfig } from "@/lib/site-config";
import { money } from "@/lib/money";
import { cartContentsLabel, referenceQuantityUnit } from "@/lib/store-sales-lot";
import { useWhatsAppPhone } from "./WhatsAppProvider";
import { useShopScope } from "./ShopScope";
import { inquiryText } from "./CartEditing";
import { InquiryDialog } from "./InquiryDialog";
import type { Inquiry } from "./inquiry";
import styles from "./CartEditor.module.css";

function cartInquiry(lines: CartSummaryLine[], base: string, single: boolean): Inquiry {
  let subtotal = 0;
  const items = lines.map(line => {
    const code = line.chosenReference || line.productCode;
    const title = line.name + (code && !line.name.includes(code) ? " · " + code : "");
    if (!line.available || !line.packageValid || !line.packagePriceCents) {
      return { title, detail: "Preço e disponibilidade a confirmar · fora do subtotal" };
    }
    subtotal += line.lineTotalCents;
    const unit = line.referenceUnit === "lote" ? line.quantity + " " + referenceQuantityUnit(line.slug)
      : cartContentsLabel(line.slug, line.quantity, line.packagePieces);
    const label = line.referenceUnit
      ? line.referenceUnit + (line.packageCount === 1 ? "" : "s")
      : line.packageCount === 1 ? "embalagem" : "embalagens";
    return { title, detail: line.packageCount + " " + label + " · " + unit,
      cost: money(line.packagePriceCents) + " × " + line.packageCount + " = " + money(line.lineTotalCents) };
  });
  return {
    base, message: inquiryText(lines),
    title: single ? items[0].title : "Subtotal sem frete",
    detail: single ? items[0].detail : lines.length + (lines.length === 1 ? " produto" : " produtos"),
    total: subtotal ? money(subtotal) : "Sob consulta",
    items: single ? undefined : items
  };
}

export function CartInquiry({ lines, single = false, compact = false }: { lines: CartSummaryLine[]; single?: boolean; compact?: boolean }) {
  const phone = useWhatsAppPhone();
  const scope = useShopScope();
  const [visit, setVisit] = useState<{ inquiry: Inquiry; opener: HTMLElement; scope: string | null } | null>(null);
  if (visit && (scope !== visit.scope || !lines.length)) setVisit(null);
  if (!lines.length) return null;
  return <>
    <button type="button" className={single || compact ? styles.ask : "button secondary wide " + styles.ask}
      aria-haspopup="dialog" aria-label={single ? "Consultar " + lines[0].name + " no WhatsApp" : compact ? "Consultar pedido no WhatsApp" : undefined}
      onClick={event => setVisit({ inquiry: cartInquiry(lines, buildWhatsAppBaseHref(phone), single), opener: event.currentTarget, scope })}>
      <MessageCircle size={16} aria-hidden />{single ? "Consultar" : compact ? "Consultar pedido" : siteConfig.whatsapp.cartCta}
    </button>
    {visit && scope === visit.scope && <InquiryDialog inquiry={visit.inquiry} opener={visit.opener} onDismiss={() => setVisit(null)} />}
  </>;
}
