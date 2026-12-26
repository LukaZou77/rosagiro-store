import "server-only";
import { transport, type Profiles } from "./jt-profiles";
import { simulatedPaymentEnabled } from "./payments";

import { requestReviewedQuote, type JtBasket, type JtRate } from "./jt-quote-core";
export { validJtItems, type JtBasket, type JtRate } from "./jt-quote-core";
import { isJtCheckoutEnabled } from "./jt-lab-mode";
export { isJtCheckoutEnabled, isJtExistingLocalEnabled, releaseUnavailable } from "./jt-lab-mode";
export function isJtLocalSimulation() { return isJtCheckoutEnabled() && simulatedPaymentEnabled(); }

// Keep this independent of the feature flag. A disabled or misconfigured demo
// must never fall back to manual transfers or a real payment provider.
export function isJtDemoDatabase() {
  try { return decodeURIComponent(new URL(process.env.DATABASE_URL ?? "").pathname) === "/rg_demo248"; }
  catch { return false; }
}

export function allowsJtDemoPayment(method: unknown) {
  return !isJtDemoDatabase() ||
    (method === "SIMULATED" && process.env.PAYMENT_MODE === "simulated" && isJtLocalSimulation());
}

export async function quoteJtFreight(input: { cep: string; items: JtBasket; goodsCents: number; profiles?: Profiles | null }): Promise<JtRate | null> {
  if (!isJtCheckoutEnabled()) return null;
  const extra = transport(input.profiles);
  if (!extra) return null;
  return requestReviewedQuote({ cep: input.cep, items: input.items, goodsCents: input.goodsCents, extra });
}
