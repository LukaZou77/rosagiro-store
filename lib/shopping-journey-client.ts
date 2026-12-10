import { analyticsPrivacySignalEnabled, getAnalyticsSessionId } from "@/lib/browser-analytics";
import type { ShoppingStage } from "@/lib/shopping-stages";

const cartAddedKey = "rosagiro:journey:added";

export function trackShoppingStage(stage: ShoppingStage) {
  if (typeof window === "undefined" || analyticsPrivacySignalEnabled()) return;
  try {
    const sessionId = getAnalyticsSessionId();
    if (!sessionId) return;
    const stages = [stage];
    if (stage === "cart_add") sessionStorage.setItem(cartAddedKey, sessionId);
    if (stage === "checkout_open" && sessionStorage.getItem(cartAddedKey) === sessionId) {
      stages.push("checkout_after_add");
    }
    void fetch("/api/analytics/shopping-stages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "omit",
      referrerPolicy: "strict-origin",
      keepalive: true,
      body: JSON.stringify({ stages, sessionId })
    }).catch(() => {});
  } catch {
    // Browser privacy settings can disable storage independently of checkout.
  }
}
