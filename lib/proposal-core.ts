import type { CartSummary } from "./cart-summary";
import { wholesaleMinimumOrderCents } from "./site-config";
import { MAX_WHOLESALE_ORDER_TOTAL_CENTS, wholesaleReferenceUnitPriceCents } from "./wholesale-order";

export type ProposalLine = {
  code: string;
  name: string;
  brand: string;
  image: string;
  quantity: number;
  packagePieces: number;
  packagePriceCents: number;
  productSlug?: string;
  volume?: string;
  subcategory?: string;
  weightGrams?: number | null;
};

type ProposalSummary = Omit<CartSummary, "lines"> & {
  lines: (CartSummary["lines"][number] & { packagePieces: number; packagePriceCents: number })[];
};
export type ProposalView = {
  enabled: boolean;
  expiresAt: string;
  summary: ProposalSummary;
  delivery: { freteCentavos: number; prazoDias: number; validUntil: string } | null;
};

export function isProposalToken(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
}

export function proposalTotal(lines: ProposalLine[]) {
  return lines.reduce((sum, line) => sum + (line.quantity / line.packagePieces) * line.packagePriceCents, 0);
}

function positive(value: unknown, max: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1 && value <= max;
}

function field(value: unknown, max: number, required = true) {
  if (typeof value !== "string" || value.length > max || (required && !value.trim()) || /[\r\n\t]/.test(value)) {
    throw new Error("Confira a descrição e o código de cada produto.");
  }
  return value.trim();
}

function safePhoto(value: unknown) {
  if (typeof value !== "string") throw new Error("Foto inválida.");
  if (!value || (value.length <= 80000 && /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(value))) return value;
  if (value.length <= 1500 && (value.startsWith("/") && !/^\/[\\/]/.test(value) ||
    /^https:\/\/(?:[a-z0-9-]+\.public\.blob\.vercel-storage\.com|(?:www\.)?rosagiro\.com\.br)\//i.test(value))) return value;
  throw new Error("Foto inválida.");
}

export function validateProposalLines(value: unknown): ProposalLine[] {
  if (!Array.isArray(value) || !value.length || value.length > 100) throw new Error("Selecione entre 1 e 100 itens.");
  const seen = new Set<string>();
  let photoBytes = 0;
  const lines = value.map((v): ProposalLine => {
    if (!v || !positive(v.quantity, 10000) || !positive(v.packagePieces, 10000) ||
        v.quantity % v.packagePieces !== 0 || !positive(v.packagePriceCents, 10_000_000)) {
      throw new Error("Confira a quantidade, a embalagem e o valor de cada item.");
    }
    const code = field(v.code, 80);
    const slug = v.productSlug === undefined ? undefined : field(v.productSlug, 250);
    if (slug && !/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(slug)) throw new Error("Referência inválida.");
    const key = slug ? "catalog:" + slug : "manual:" + code.toUpperCase();
    if (seen.has(key)) throw new Error("Há produtos repetidos na lista.");
    seen.add(key);
    const image = safePhoto(v.image);
    photoBytes += image.length;
    if (photoBytes > 1500000) throw new Error("As imagens são muito grandes.");
    if (v.weightGrams != null && !positive(v.weightGrams, 1_000_000)) throw new Error("Peso inválido.");
    return {
      code, name: field(v.name, 200), brand: field(v.brand, 100), image,
      quantity: v.quantity, packagePieces: v.packagePieces, packagePriceCents: v.packagePriceCents,
      ...(slug ? { productSlug: slug } : {}),
      volume: field(v.volume ?? "", 256, false), subcategory: field(v.subcategory ?? "", 120, false),
      weightGrams: v.weightGrams ?? null
    };
  });
  const total = proposalTotal(lines);
  if (total < wholesaleMinimumOrderCents || total > MAX_WHOLESALE_ORDER_TOTAL_CENTS) {
    throw new Error("O valor está fora dos limites de compra no atacado.");
  }
  return lines;
}

export function proposalSummary(lines: ProposalLine[]): ProposalSummary {
  const subtotalCents = proposalTotal(lines);
  return {
    lines: lines.map((row, index) => ({
      slug: row.productSlug ?? "atendimento-" + (index + 1) + "-" + row.code.toLowerCase().replace(/[^a-z0-9_-]/g, "-"),
      name: row.name, brandName: row.brand, productCode: row.code, image: row.image,
      priceCents: wholesaleReferenceUnitPriceCents(row.packagePriceCents, row.packagePieces),
      requestedQuantity: row.quantity, quantity: row.quantity, quantityLimit: row.quantity, stockQuantity: null,
      packagePieces: row.packagePieces, packageCount: row.quantity / row.packagePieces, packagePriceCents: row.packagePriceCents,
      packageValid: true, available: true, active: true, warning: "",
      lineTotalCents: (row.quantity / row.packagePieces) * row.packagePriceCents
    })),
    subtotalCents, totalCents: subtotalCents, discountCents: 0, minimumOrderCents: wholesaleMinimumOrderCents,
    remainingToMinimumCents: 0, minimumReached: true, packageReady: true, recommendations: []
  };
}

export function matchesProposal(summary: CartSummary, items: { slug: string; quantity: number }[], subtotal: number) {
  if (summary.subtotalCents !== subtotal || items.length !== summary.lines.length) return false;
  const quantities = new Map(items.map(i => [i.slug, i.quantity]));
  return quantities.size === items.length && summary.lines.every(i => quantities.get(i.slug) === i.quantity);
}

export function canUseProposal(row: { enabled: boolean; revokedAt: Date | null; expiresAt: Date; orderNumber: string | null }, now = Date.now()) {
  return row.enabled && !row.revokedAt && !row.orderNumber && row.expiresAt.getTime() > now;
}
