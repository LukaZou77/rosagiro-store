export function analyticsPath(value: unknown) {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw.startsWith("/") || raw.startsWith("//")) return null;
  const path = raw.split(/[?#]/, 1)[0].replace(/\/{2,}/g, "/").slice(0, 220);
  if (/^\/(?:admin|api)(?:\/|$)/i.test(path)) return null;
  if (/^\/pedido\//i.test(path)) return "/pedido/[orderNumber]";
  if (/^\/pagamento-simulado\//i.test(path)) return "/pagamento-simulado/[orderNumber]";
  return path;
}

export function analyticsReferrerOrigin(referrer: string) {
  try {
    const url = new URL(referrer);
    return ["http:", "https:"].includes(url.protocol) ? url.origin : "";
  } catch {
    return "";
  }
}
