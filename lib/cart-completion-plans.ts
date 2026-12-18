import type { CartSummary, CartSummaryLine } from "./cart-summary";
import { MAX_WHOLESALE_LINE_QUANTITY, MAX_WHOLESALE_ORDER_TOTAL_CENTS } from "./wholesale-order";

type Candidate = Pick<CartSummaryLine, "slug" | "name" | "image" | "quantityLimit" | "referenceUnit"> & {
  packagePieces: number;
  packagePriceCents: number;
  current: number;
};

export type PlanItem = Candidate & { packs: number };
export type CompletionPlan = { items: PlanItem[]; amount: number; packs: number };

// Both sources are bounded. Existing lines are eligible for increments only after
// subtracting the quantity already in the cart from the server's per-SKU limit.
export function completionPlans(summary: CartSummary): CompletionPlan[] {
  const gap = summary.minimumOrderCents - summary.subtotalCents;
  if (!summary.packageReady || gap <= 0 || !summary.subtotalCents) return [];
  const options: CompletionPlan[] = [];
  const seen = new Set(summary.lines.map(line => line.slug));
  const candidates: Candidate[] = [];
  for (const item of summary.recommendations.slice(0, 32)) {
    if (!seen.has(item.slug)) candidates.push({ ...item, current: 0 });
    seen.add(item.slug);
  }
  for (const line of summary.lines.slice(0, 24)) {
    if (line.available && line.packageValid && line.packagePieces && line.packagePriceCents) {
      candidates.push({ ...line, packagePriceCents: line.packagePriceCents, packagePieces: line.packagePieces, current: line.quantity });
    }
  }
  function fits(item: Candidate, packs: number) {
    return Number.isSafeInteger(item.packagePieces) && item.packagePieces > 0 &&
      Number.isSafeInteger(item.packagePriceCents) && item.packagePriceCents > 0 &&
      item.current + packs * item.packagePieces <= Math.min(item.quantityLimit, MAX_WHOLESALE_LINE_QUANTITY);
  }
  function offer(items: PlanItem[], amount: number, packs: number) {
    if (amount + summary.subtotalCents <= MAX_WHOLESALE_ORDER_TOTAL_CENTS) options.push({ items, amount, packs });
  }

  for (const [i, first] of candidates.entries()) {
    for (let packs = 1; packs <= 4 && fits(first, packs); packs++) {
      const cost = packs * first.packagePriceCents;
      if (cost >= gap) {
        offer([{ ...first, packs }], cost, packs);
        break;
      }
      for (let j = i + 1; j < candidates.length && packs < 4; j++) {
        const second = candidates[j];
        const extra = Math.ceil((gap - cost) / second.packagePriceCents);
        if (packs + extra > 4 || !fits(second, extra)) continue;
        const amount = cost + extra * second.packagePriceCents;
        if (amount - first.packagePriceCents >= gap) continue;
        offer([{ ...first, packs }, { ...second, packs: extra }], amount, packs + extra);
      }
    }
  }
  const repeated = (plan: CompletionPlan) => Number(plan.items.some(item => item.current > 0));
  options.sort((a, b) => a.amount - b.amount || repeated(a) - repeated(b) || a.packs - b.packs || a.items.length - b.items.length);
  const chosen: CompletionPlan[] = [];
  const combinations = new Set<string>();
  for (const plan of options) {
    const key = JSON.stringify(plan.items.map(item => item.slug));
    if (combinations.has(key) || chosen.some(other => other.amount === plan.amount)) continue;
    combinations.add(key);
    chosen.push(plan);
    if (chosen.length === 3) break;
  }
  return chosen;
}
