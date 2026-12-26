import { combinedFreightCopy } from "@/lib/freight-copy";
export type Inquiry = {
  base: string;
  message: string;
  title: string;
  detail?: string;
  total?: string;
  items?: { title: string; detail: string; cost?: string }[];
};

export function productInquiry(href: string, data: { rgInquiry?: string; rgCode?: string; rgPack?: string }): Inquiry | null {
  const { rgInquiry: name, rgCode: code } = data;
  const pack = data.rgPack?.replace(/^1 unidades\b/, "1 unidade");
  if (!name) return null;
  let url: URL;
  try { url = new URL(href); } catch { return null; }
  const original = url.searchParams.get("text");
  if (!original || url.origin !== "https://wa.me" || !/^\/\d+$/.test(url.pathname)) return null;
  const reference = code && !name.toLowerCase().includes(code.toLowerCase()) ? "Ref. " + code : "";
  const link = original.match(/https?:\/\/[^\s]+\/produto\/[^\s]+/)?.[0];
  // Selection-dependent and unpriced products retain the server's exact question.
  const message = pack && link
    ? ["Olá! Gostaria de consultar 1 embalagem de " + name + ".", reference, "Embalagem: " + pack,
      "Podem confirmar a disponibilidade e a validade do lote?",
      combinedFreightCopy ? "Podem confirmar o frete e o prazo para o meu CEP?" : "Sei que o frete é à parte. Quanto fica para o meu CEP?", link].filter(Boolean).join("\n")
    : original + (reference && code && !original.includes(code) ? "\n" + reference : "");
  return { base: url.origin + url.pathname, message, title: name,
    detail: [reference, pack ? "1 embalagem · " + pack : ""].filter(Boolean).join(" · ") };
}

export function inquiryDelivery(base: string, draft: string) {
  // Keep space for the store's service reference added on outbound activation.
  const url = new URL(base);
  url.searchParams.set("text", draft);
  const long = url.href.length > 1880;
  return { long, href: long ? base : url.href };
}
