"use client";

import { useId, useSyncExternalStore } from "react";
import { Store, Truck, Package } from "lucide-react";
import type { DeliveryMode } from "@/lib/freight-policy";
import { siteConfig } from "@/lib/site-config";
import styles from "./DeliveryChoice.module.css";

// Remember the selected service in this tab only. Never persist a fee.
const key = "rg:delivery:mode:v1";
const changed = "rg-delivery-mode-changed";
let fallback: DeliveryMode | undefined;
function subscribe(refresh: () => void) {
  window.addEventListener(changed, refresh);
  window.addEventListener("pageshow", refresh);
  return () => {
    window.removeEventListener(changed, refresh);
    window.removeEventListener("pageshow", refresh);
  };
}

export function savedDeliveryMode(): DeliveryMode {
  if (fallback) return fallback;
  try {
    const saved = window.sessionStorage.getItem(key);
    if (saved === "PICKUP" || saved === "CUSTOMER_CARRIER") return saved;
  } catch { /* The customer can still choose on the current page. */ }
  return "JT";
}

export function chooseDelivery(mode: DeliveryMode) {
  try {
    if (mode === "JT") window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, mode);
    fallback = undefined;
  } catch { fallback = mode; }
  window.dispatchEvent(new Event(changed));
}

function initial(): DeliveryMode { return "JT"; }

export function useDeliveryMode(enabled: boolean) {
  const mode = useSyncExternalStore(subscribe, savedDeliveryMode, initial);
  return enabled ? mode : "JT";
}

const location = siteConfig.pickupLocation;
const options = [
  { id: "JT", label: "J&T Express", hint: "Entrega no seu endereço", Icon: Truck },
  { id: "PICKUP", label: "Retirada na loja", hint: location.city + " · " + location.state, Icon: Store },
  { id: "CUSTOMER_CARRIER", label: "Transporte por sua conta", hint: "Transportadora ou excursão", Icon: Package }
] as const;
export const deliveryName = (mode: DeliveryMode) => options.find(o => o.id === mode)!.label;

export function DeliveryChoice({ mode, onChange, disabled = false }: {
  mode: DeliveryMode;
  onChange: (mode: DeliveryMode) => void;
  disabled?: boolean;
}) {
  const name = useId();
  return (
    <section className={styles.choice} id="rg-delivery-options" aria-labelledby={name}>
      <h2 id={name}>Como quer receber?</h2>
      <section role="radiogroup" aria-labelledby={name} className={styles.list}>
        {options.map(({ id, label, hint, Icon }) => (
          <label key={id} className={styles.option} data-selected={mode === id}>
            <input type="radio" name="deliveryMode" value={id}
              checked={mode === id} disabled={disabled} onChange={() => onChange(id)} />
            <Icon aria-hidden="true" size={20} strokeWidth={1.8} />
            <span><b>{label}</b><small>{hint}</small></span>
          </label>
        ))}
      </section>
      {mode !== "JT" && <p role="status" className={styles.note}>
        {mode === "PICKUP" ? "Aguarde a confirmação pelo WhatsApp antes de ir à loja." :
          "Combine a retirada pelo WhatsApp. Você paga o transporte diretamente a quem contratar."}
        <span>{location.streetAddress} · {location.city}/{location.state}</span>
      </p>}
    </section>
  );
}
