import "server-only";


import { canReleaseCheckout, canReleaseDispatch } from "./jt-release-config";
import { hasReleaseEndpoint } from "./jt-release-transport";

export function releaseRequested() {
  return process.env.RG_JT_RELEASE_CHECKOUT === "1" ||
    process.env.NEXT_PUBLIC_RG_FREIGHT_COPY === "combined-release";
}

export function isJtReleaseCheckoutEnabled() {
  return process.env.NEXT_PUBLIC_RG_FREIGHT_COPY === "combined-release" &&
    canReleaseCheckout(process.env) && hasReleaseEndpoint();
}

export function isJtReleaseDispatchEnabled() {
  return canReleaseDispatch(process.env);
}

export function releaseUnavailable() {
  return releaseRequested() && !isJtReleaseCheckoutEnabled();
}

export const isJtCheckoutEnabled = isJtReleaseCheckoutEnabled;
export const isJtExistingLocalEnabled = () => false;
export const isJtLocalCheckoutEnabled = () => false;
export const isJtCloudCheckoutEnabled = () => false;
export const usesLocalBridge = () => false;
