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

type ContinuousPreference = "on" | "off";

function readContinuousPreference(scope: string): ContinuousPreference | null {
  const value = readStore("rg:continuous:" + scope);
  return value === "on" || value === "off" ? value : null;
}

export function continuousEnabled(scope: string) {
  return readContinuousPreference(scope) !== "off";
}

export function saveContinuousPreference(scope: string, preference: ContinuousPreference) {
  saveStore("rg:continuous:" + scope, preference);
}

export function inheritGuestContinuousPreference(customerId: string) {
  const guestPreference = readContinuousPreference("guest");
  const scope = "customer:" + customerId;
  if (guestPreference && readContinuousPreference(scope) === null) {
    saveContinuousPreference(scope, guestPreference);
  }
}
