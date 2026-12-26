import type { CartSummaryLine } from "@/lib/cart-summary";
import { formatCep } from "@/lib/cep";
import type { ReviewedFreight } from "@/lib/freight-policy";
import { cartContentsLabel, referenceQuantityUnit } from "@/lib/store-sales-lot";
import { MAX_WHOLESALE_ORDER_TOTAL_CENTS } from "@/lib/wholesale-order";
import type { Inquiry } from "./inquiry";

// Only the public quote pair authorizes payment. A hold/error response must
// never become payable, even if it also carries a stale price or estimate.
export function readDeliveryQuote(data: unknown, digits: string, subtotal: number): ReviewedFreight | null {
  if (!data || typeof data !== "object" || Object.keys(data).length !== 2 ||
      !/^\d{8}$/.test(digits) || !Number.isSafeInteger(subtotal) || subtotal < 1) return null;
  const { freteCentavos, prazoDias } = data as Partial<ReviewedFreight>;
  if (typeof freteCentavos !== "number" || !Number.isSafeInteger(freteCentavos) || freteCentavos < 1 ||
      freteCentavos > MAX_WHOLESALE_ORDER_TOTAL_CENTS - subtotal ||
      typeof prazoDias !== "number" || !Number.isSafeInteger(prazoDias) || prazoDias < 1 || prazoDias > 365) return null;
  return { cep: digits, freteCentavos, prazoDias };
}

type Item = Pick<CartSummaryLine, "name" | "slug" | "productCode" | "chosenReference" |
  "referenceUnit" | "packagePieces" | "requestedQuantity" | "quantity" | "available" | "packageValid">;

// Build the draft from reviewed, public display fields only. No form fields,
// checkout identifiers, backend errors, amounts or packing data belong here.
export function deliveryInquiry(base: string, cep: string, lines: readonly Item[]): Inquiry {
  const destination = /^\d{5}-?\d{3}$/.test(cep) ? " para o CEP " + formatCep(cep) : "";
  const review = lines.some(line => !line.available || !line.packageValid);
  const items = lines.map(line => {
    const ref = (line.chosenReference || line.productCode || "").trim();
    // A removed listing can have the raw shopping-cart key in place of a name.
    const name = line.quantity > 0 ? line.name.replace(/\s+/g, " ").trim() : "Produto indisponível";
    const title = ref && !name.includes(ref) ? name + " · " + ref : name;
    const qty = line.requestedQuantity;
    const units = line.referenceUnit === "lote" ? qty + " " + referenceQuantityUnit(line.slug)
      : cartContentsLabel(line.slug, qty, line.packagePieces).replace(/^1 unidades$/, "1 unidade");
    return "- " + units + " · " + title + (!line.available || !line.packageValid ? " (a confirmar)" : "");
  });
  const question = review ? "Podem conferir os itens, o frete e o prazo" : "Podem confirmar o frete e o prazo";
  return {
    base, title: review ? "Itens e entrega" : "Frete e prazo",
    detail: lines.length + (lines.length === 1 ? " item" : " itens") + destination,
    message: ["Oi! " + question + destination + "?", ...items].join("\n")
  };
}
