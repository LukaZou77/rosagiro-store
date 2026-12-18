"use client";

import { useSyncExternalStore } from "react";
import { useCustomerSession } from "./CustomerSession";

const subscribe = () => () => {};
export function useShopScope() {
  const { customer } = useCustomerSession();
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  return !hydrated ? null : customer ? "customer:" + customer.id : "guest";
}

const volatile = new Map<string, string | null>();
export function readStore(key: string) {
  if (volatile.has(key)) return volatile.get(key) ?? null;
  try { return localStorage.getItem(key); } catch { return null; }
}
export function saveStore(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    volatile.delete(key);
  } catch { volatile.set(key, value); }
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
  const key = "rg:continuous:" + scope;
  const enabled = useSyncExternalStore(watchSwitch, () => readStore(key) !== "off", () => true);
  return { enabled, toggle() {
    if (!scope) return;
    saveStore(key, enabled ? "off" : "on");
    window.dispatchEvent(new Event(switchEvent));
  }};
}
