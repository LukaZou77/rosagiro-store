import "server-only";
import { isJtLocalCheckoutEnabled, isJtExistingLocalEnabled, isJtReleaseDispatchEnabled } from "./jt-lab-mode";
import { simulatedPaymentEnabled } from "./payments";

// Admin fulfillment only. Disabling quotes must leave the original receipt
// checks intact for existing orders without enabling checkout or new payments.
export function jtDispatchAccess() {
  if (isJtReleaseDispatchEnabled()) return { enabled: true, simulation: false };
  const enabled = isJtLocalCheckoutEnabled() || isJtExistingLocalEnabled();
  return { enabled, simulation: enabled && simulatedPaymentEnabled() };
}
