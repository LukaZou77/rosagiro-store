import "server-only";
import type { Profiles } from "./jt-profiles";
import { MAX_WHOLESALE_LINE_QUANTITY, MAX_WHOLESALE_ORDER_TOTAL_CENTS } from "./wholesale-order";
import { freightRequest } from "./jt-transport";
export type JtBasket = { slug: string; quantity: number }[];
export type JtRate = { freteCentavos: number; prazoDias: number };

export function validJtItems(items: unknown): items is JtBasket {
  if (!Array.isArray(items) || items.length < 1 || items.length > 500) return false;
  const seen = new Set<string>();
  for (const line of items) {
    if (!line || typeof line.slug !== "string" || line.slug.length > 256 ||
        !/^[a-zA-Z0-9][a-zA-Z0-9_-]*(?:#ref-[a-zA-Z0-9._/-]+)?$/.test(line.slug) ||
        !Number.isSafeInteger(line.quantity) || line.quantity <= 0 || line.quantity > MAX_WHOLESALE_LINE_QUANTITY ||
        seen.has(line.slug)) return false;
    seen.add(line.slug);
  }
  return true;
}

// Never forward an address, account, document, cart price supplied by the browser, or a customer identifier.
type ReviewedCart = { cep: string; items: JtBasket; goodsCents: number; extra: { profiles?: Profiles } };
export async function requestReviewedQuote(input: ReviewedCart): Promise<JtRate | null> {
  const result = await reviewQuoteResult(input);
  return result === "hold" ? null : result;
}

export async function reviewQuoteResult(input: ReviewedCart): Promise<JtRate | "hold" | null> {
  const { cep, items, goodsCents } = input;
  const extra = input.extra;
  if (!extra || Object.keys(extra).some(k => k !== "profiles")) return null;
  const port = Number(process.env.RG_FREIGHT_PORT || "49648");
  if (typeof cep !== "string" || !/^\d{5}-?\d{3}$/.test(cep) ||
      !validJtItems(items) || !Number.isSafeInteger(goodsCents) || goodsCents < 1 ||
      goodsCents > MAX_WHOLESALE_ORDER_TOTAL_CENTS || !Number.isInteger(port) || port < 1024 || port > 65535) return null;
  try {
    const response = await freightRequest(port, "quote", {
      cep: cep.replace("-", ""), basket: Object.fromEntries(items.map(({slug,quantity}) =>
        [slug,quantity])), unit: "units", mode: "checkout", goodsCents, ...extra
    });
    if (response.status === 422) {
      const hold = await response.json();
      return hold?.status === "confirmar_com_atendimento" && Object.keys(hold).length === 1 ? "hold" : null;
    }
    if (!response.ok) return null;
    const rate = await response.json();
    // The mutually authenticated bridge returns a verified manual decision
    // with HTTP 200. The protected cloud adapter uses 422 for that same body.
    if (rate?.status === "confirmar_com_atendimento" && Object.keys(rate).length === 1) return "hold";
    if (!rate || Object.keys(rate).length !== 2 || !Number.isSafeInteger(rate.freteCentavos) || rate.freteCentavos < 1 ||
        rate.freteCentavos > MAX_WHOLESALE_ORDER_TOTAL_CENTS - goodsCents || !Number.isSafeInteger(rate.prazoDias) ||
        rate.prazoDias < 1 || rate.prazoDias > 365) return null;
    return { freteCentavos: rate.freteCentavos, prazoDias: rate.prazoDias };
  } catch { return null; }
}
