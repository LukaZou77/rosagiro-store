"use client";

import { useSyncExternalStore } from "react";
import { continuousEnabled, saveContinuousPreference } from "@/lib/shop-preferences";
import { useCustomerSession } from "./CustomerSession";

export { readStore, saveStore } from "@/lib/shop-preferences";

const subscribe = () => () => {};
export function useShopScope() {
  const { customer } = useCustomerSession();
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  return !hydrated ? null : customer ? "customer:" + customer.id : "guest";
}

const switchEvent = "rg:continuous";
function watchSwitch(refresh: () => void) {
  window.addEventListener(switchEvent, refresh);
  window.addEventListener("storage", refresh);
  return () => {
    window.removeEventListener(switchEvent, refresh);
    window.removeEventListener("storage", refresh);
  };
}
export function useContinuous() {
  const scope = useShopScope();
  const enabled = useSyncExternalStore(watchSwitch, () => !scope || continuousEnabled(scope), () => true);
  return { enabled, ready: scope !== null, toggle() {
    if (!scope) return;
    saveContinuousPreference(scope, continuousEnabled(scope) ? "off" : "on");
    window.dispatchEvent(new Event(switchEvent));
  }};
}
