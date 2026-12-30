import { jtQuoteDeadline } from "./jt-rate-validity";
import { MAX_WHOLESALE_ORDER_TOTAL_CENTS } from "./wholesale-order";

export type FreightInput = { cep: string; freteCentavos: number; prazoDias: number };
export type ApprovedRate = FreightInput & { validUntil: Date; confirmedAt: Date };

type SavedFields = {
  freightCep: string | null;
  freightCents: number | null;
  freightDays: number | null;
  freightApprovedAt: Date | null;
  expiresAt: Date;
};

export function normalizeFreight(input: FreightInput) {
  if (typeof input?.cep !== "string" || !/^\d{5}-?\d{3}$/.test(input.cep) ||
      input.cep.replace("-", "") === "00000000" ||
      !Number.isSafeInteger(input.freteCentavos) || input.freteCentavos < 1 ||
      input.freteCentavos >= MAX_WHOLESALE_ORDER_TOTAL_CENTS ||
      !Number.isSafeInteger(input.prazoDias) || input.prazoDias < 1 || input.prazoDias > 365) return null;
  return { cep: input.cep.replace("-", ""), freteCentavos: input.freteCentavos, prazoDias: input.prazoDias };
}

// Keep an expired confirmation distinct from a link that never had an override.
// Only explicit removal by an admin restores the standard automatic quote.
export function confirmedFreight(row: SavedFields): ApprovedRate | null {
  const { freightCep, freightCents, freightDays, freightApprovedAt } = row;
  if (freightCep == null && freightCents == null && freightDays == null && freightApprovedAt == null) return null;
  const parsed = normalizeFreight({cep: freightCep ?? "", freteCentavos: freightCents ?? 0, prazoDias: freightDays ?? 0});
  if (!parsed || !freightApprovedAt) throw new Error("Invalid freight confirmation");
  return {
    ...parsed, confirmedAt: freightApprovedAt,
    validUntil: new Date(Math.min(row.expiresAt.getTime(), jtQuoteDeadline(freightApprovedAt.getTime())))
  };
}

export function rateForCep(rate: ApprovedRate, cep: string, now = Date.now()) {
  if (now < rate.confirmedAt.getTime() || now >= rate.validUntil.getTime() ||
      !/^\d{5}-?\d{3}$/.test(cep) || rate.cep !== cep.replace("-", "")) return null;
  return { freteCentavos: rate.freteCentavos, prazoDias: rate.prazoDias };
}
