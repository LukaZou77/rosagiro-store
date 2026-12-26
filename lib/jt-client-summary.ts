import type { RefObject } from "react";
import type { CartSummary } from "./cart-summary";
import type { EarlyQuote } from "./early-cart";
import { jtQuoteCurrent } from "./jt-rate-validity";
import { postStoreJson } from "./store-request";

type Body = { items: { slug: string; quantity: number }[]; summaryOnly?: boolean; previewOnly?: boolean };
type Slot = RefObject<EarlyQuote | null>;

function restoredCep() {
  if (process.env.NEXT_PUBLIC_RG_FREIGHT_COPY !== "combined-release" ||
      typeof window === "undefined" ||
      !["/carrinho","/checkout"].includes(location.pathname)) return "";
  try {
    if (sessionStorage.getItem("rg:delivery:mode:v1")) return "";
    const cep = sessionStorage.getItem("rg:jt:delivery-cep") || "";
    return /^\d{8}$/.test(cep) && cep !== "00000000" ? cep : "";
  } catch { return ""; }
}

// Use only the quote returned by this page's own server review. Nothing is
// carried from the cart to checkout, a later edit or a retry.
export async function postCartReview(body: Body, signal: AbortSignal, slot?: Slot) {
  if (slot) slot.current = null;
  const restoreCep = slot && !body.previewOnly && !body.summaryOnly ? restoredCep() : "";
  const started = Date.now();
  const { ok, data } = await postStoreJson<CartSummary & { displayRate?: unknown }>("/api/cart/summary",
    restoreCep ? { ...body, restoreCep } : body, signal);
  const rate = data?.displayRate;
  if (data) delete data.displayRate;
  if (slot && restoreCep && ok && rate && !signal.aborted && data.packageReady && !data.error &&
      !data.orderLimitNotice && Array.isArray(data.lines) && data.lines.length === body.items.length &&
      data.lines.every((row, i) => row.available && row.packageValid && row.slug === body.items[i].slug &&
        row.quantity === body.items[i].quantity && row.requestedQuantity === row.quantity) &&
      data.lines.reduce((sum, row) => sum + row.lineTotalCents, 0) === data.subtotalCents) {
    const expected = JSON.stringify({ cep: restoreCep, items: body.items, reviewedSubtotalCents: data.subtotalCents });
    let used = false;
    slot.current = (wire, abort) => {
      const now = Date.now();
      if (used || abort.aborted || signal.aborted || wire !== expected || restoredCep() !== restoreCep ||
          now - started >= 6000 || !jtQuoteCurrent(started, now)) return null;
      used = true;
      // useJtRate still applies readDeliveryQuote to the public response.
      return { started, pending: Promise.resolve({ ok: true, data: rate }) };
    };
  }
  return { ok, data };
}
