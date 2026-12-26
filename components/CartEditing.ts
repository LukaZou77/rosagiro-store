import { combinedFreightCopy } from "@/lib/freight-copy";
import type { CartLine } from "./CartCount";
import type { CartSummary, CartSummaryLine } from "@/lib/cart-summary";
import { MAX_WHOLESALE_LINE_QUANTITY, MAX_WHOLESALE_ORDER_TOTAL_CENTS, wholesaleOrderTotalLimitNotice } from "@/lib/wholesale-order";
import { cartContentsLabel, referenceQuantityUnit } from "@/lib/store-sales-lot";
import { money } from "@/lib/money";

export type Basket = { cart: CartLine[]; later: CartLine[] };
export type CartDelta = { slug: string; cart: number; later: number };
export type CartEdit = { before: CartDelta; after: CartDelta };

export function counts(basket: Basket, slug: string): CartDelta {
  return {
    slug,
    cart: basket.cart.find(item => item.slug === slug)?.quantity ?? 0,
    later: basket.later.find(item => item.slug === slug)?.quantity ?? 0
  };
}

export function edit(basket: Basket, { slug, cart, later }: CartDelta): CartEdit {
  const before = counts(basket, slug);
  return { before, after: { slug, cart: before.cart + cart, later: before.later + later } };
}

export function applyEdits(basket: Basket, changes: CartEdit[], undo = false): Basket | null {
  const next = new Map<string, CartDelta>();
  for (const change of changes) {
    const expected = undo ? change.after : change.before;
    const target = undo ? change.before : change.after;
    const current = counts(basket, expected.slug);
    if (current.cart !== expected.cart || current.later !== expected.later || next.has(expected.slug)) return null;
    if ([target.cart, target.later].some(n => !Number.isSafeInteger(n) || n < 0 || n > MAX_WHOLESALE_LINE_QUANTITY)) return null;
    next.set(expected.slug, target);
  }
  function update(key: keyof Basket) {
    const result = new Map(basket[key].map(item => [item.slug, item.quantity]));
    for (const row of next.values()) {
      if (row[key]) result.set(row.slug, row[key]);
      else result.delete(row.slug);
    }
    return Array.from(result, ([slug, quantity]) => ({ slug, quantity }));
  }
  return { cart: update("cart"), later: update("later") };
}

export function validPackInput(value: string, max: number) {
  const n = Number(value);
  return /^\d+$/.test(value) && Number.isSafeInteger(n) && n > 0 && n <= max;
}

// For immediate quantity feedback only. A preview can never authorize checkout.
export function previewCart(previous: CartSummary, cart: CartLine[]): CartSummary | null {
  const bySlug = new Map(previous.lines.map(line => [line.slug, line]));
  const lines: CartSummaryLine[] = [];
  for (const item of cart) {
    const line = bySlug.get(item.slug);
    if (!line) return null;
    if (line.requestedQuantity === item.quantity) {
      lines.push(line);
      continue;
    }
    if (!line.available || !line.packageValid || !line.packagePieces || !line.packagePriceCents ||
        item.quantity % line.packagePieces || item.quantity > line.quantityLimit) return null;
    const packageCount = item.quantity / line.packagePieces;
    lines.push({ ...line, requestedQuantity: item.quantity, quantity: item.quantity, packageCount,
      lineTotalCents: packageCount * line.packagePriceCents });
  }
  const subtotalCents = lines.reduce((n, line) => n + line.lineTotalCents, 0);
  const remainingToMinimumCents = Math.max(0, previous.minimumOrderCents - subtotalCents);
  return {
    ...previous, lines, subtotalCents, totalCents: subtotalCents - previous.discountCents,
    minimumReached: !remainingToMinimumCents, remainingToMinimumCents,
    recommendations: [], packageReady: false,
    orderLimitNotice: subtotalCents > MAX_WHOLESALE_ORDER_TOTAL_CENTS ? wholesaleOrderTotalLimitNotice : undefined
  };
}

export function matchesQuote(lines: CartLine[], fresh: CartSummary, quotes: Pick<CartSummaryLine, "slug" | "packagePieces" | "packagePriceCents">[]) {
  if (!fresh.packageReady || fresh.lines.length !== lines.length) return false;
  const bySlug = new Map(quotes.map(q => [q.slug, q]));
  if (quotes.some(q => {
    const other = bySlug.get(q.slug)!;
    return other.packagePieces !== q.packagePieces || other.packagePriceCents !== q.packagePriceCents;
  })) return false;
  return lines.every(({ slug, quantity }, i) => {
    const line = fresh.lines[i];
    const quote = bySlug.get(slug);
    return quote && line.slug === slug && line.available && line.packageValid && line.quantity === quantity &&
      line.packagePieces === quote.packagePieces && line.packagePriceCents === quote.packagePriceCents;
  });
}

export function inquiryText(lines: CartSummaryLine[]) {
  const parts = ["Oi! Estou montando um pedido de atacado no site da RosaGiro. Podem me ajudar a conferir estes itens?", ""];
  let total = 0;
  for (const line of lines) {
    const code = line.chosenReference || line.productCode;
    parts.push(line.name + (code ? " · Ref. " + code : " · Produto: " + line.slug));
    if (line.available && line.packageValid && line.packagePriceCents) {
      const units = line.referenceUnit === "lote" ? line.quantity + " " + referenceQuantityUnit(line.slug)
        : cartContentsLabel(line.slug, line.quantity, line.packagePieces);
      const packs = line.referenceUnit ? line.referenceUnit + (line.packageCount > 1 ? "s" : "") : "emb.";
      parts.push(line.packageCount + " " + packs + " × " + money(line.packagePriceCents) +
        " = " + money(line.lineTotalCents) + " · " + units);
      total += line.lineTotalCents;
    } else {
      parts.push("Quantidade solicitada: " + line.requestedQuantity + ". Disponibilidade e preço a confirmar (fora do subtotal).");
    }
    parts.push("");
  }
  if (total) parts.push("Subtotal sem frete: " + money(total) + ".");
  parts.push(combinedFreightCopy ? "Podem confirmar o estoque, o frete e o prazo para minha cidade?" : "Sei que o frete é pago à parte. Podem confirmar o estoque, o frete e o prazo para minha cidade?", "Cidade/UF: ");
  return parts.join("\n");
}
