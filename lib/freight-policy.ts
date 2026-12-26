export const separateFreightNotice =
  "O pagamento no site inclui somente os produtos. O frete não está incluído: será calculado conforme o peso e as dimensões reais do pacote e cobrado separadamente pelo atendimento, fora do site, após sua aprovação.";

export const separateFreightStatus = "SEPARATE_PAYMENT";
export const jtFreightStatus = "JT_QUOTED";
export const jtFreightChargeMode = "INCLUDED_IN_TOTAL";
export const jtFreightReviewNotice = "Confira o frete e o prazo para o CEP de entrega e confirme o pedido novamente.";

export type ReviewedFreight = { cep: string; freteCentavos: number; prazoDias: number };
export type DeliveryMode = "JT" | "PICKUP" | "CUSTOMER_CARRIER";
type CollectionMode = Exclude<DeliveryMode, "JT">;

export function isCollectionStatus(value: unknown): value is CollectionMode {
  return value === "PICKUP" || value === "CUSTOMER_CARRIER";
}

export function collectionForOrder(mode: CollectionMode, goodsCents: number) {
  const pickup = mode === "PICKUP";
  return {
    method: "RETIRADA_LOCAL" as const,
    shippingCents: 0,
    carrier: null,
    service: mode,
    serviceLabel: pickup ? "Retirada na loja" : "Transporte por sua conta",
    rateId: null,
    zone: null,
    city: null,
    weightGrams: 0,
    estimate: "Aguarde a confirmação de que o pedido está pronto para retirada.",
    status: mode,
    message: pickup
      ? "Combine a data e o horário da retirada na loja pelo WhatsApp."
      : "Combine a retirada pelo WhatsApp e pague diretamente à transportadora ou à excursão.",
    snapshot: {
      policyVersion: "collection-v1",
      deliveryMode: mode,
      chargeMode: "GOODS_ONLY",
      goodsCents,
      collectedOnWebsiteCents: 0,
      customerAccepted: true,
      acceptedAt: new Date().toISOString()
    }
  };
}

export function matchesDeliveryCep(value: unknown, cep: unknown): value is ReviewedFreight {
  const quote = value as Partial<ReviewedFreight> | null;
  return typeof cep === "string" && /^\d{5}-?\d{3}$/.test(cep) &&
    typeof quote?.cep === "string" && /^\d{5}-?\d{3}$/.test(quote.cep) &&
    quote.cep.replace("-", "") === cep.replace("-", "") &&
    typeof quote.freteCentavos === "number" && Number.isSafeInteger(quote.freteCentavos) && quote.freteCentavos > 0 &&
    typeof quote.prazoDias === "number" && Number.isSafeInteger(quote.prazoDias) && quote.prazoDias > 0;
}

export function jtFreightForOrder({ cep, freteCentavos, prazoDias }: ReviewedFreight, goodsCents: number) {
  const carrier = "J&T Express";
  const estimate = `${prazoDias} ${prazoDias === 1 ? "dia" : "dias"} após o envio`;
  return {
    method: "PADRAO" as const,
    shippingCents: freteCentavos,
    carrier,
    service: "JT",
    serviceLabel: carrier,
    rateId: null,
    zone: null,
    city: null,
    weightGrams: 0,
    estimate,
    status: jtFreightStatus,
    message: "O frete já está incluído no total do pedido.",
    snapshot: {
      policyVersion: "jt-included-v1",
      chargeMode: jtFreightChargeMode,
      carrier,
      cep,
      goodsCents,
      freightAmountCents: freteCentavos,
      collectedOnWebsiteCents: freteCentavos,
      prazoDias,
      customerAccepted: true,
      acceptedAt: new Date().toISOString()
    }
  };
}

export const freightTotalSelect = {
  shippingQuoteStatus: true, shippingQuoteSnapshot: true, shippingCents: true,
  subtotalCents: true, discountCents: true, totalCents: true
} as const;

// Once created, use the reviewed, stored amounts even if quoting has since stopped.
export function hasConsistentFreightTotal(order: {
  shippingQuoteStatus: string; subtotalCents: number; discountCents: number; shippingCents: number;
  totalCents: number; payment: { amountCents: number } | null; shippingQuoteSnapshot: unknown;
}) {
  const snapshot = order.shippingQuoteSnapshot as Record<string, unknown> | null;
  if (order.shippingQuoteStatus !== jtFreightStatus && !isCollectionStatus(order.shippingQuoteStatus)) {
    // Preserve legacy shipping formulas, but a new quote must never become an
    // unchecked legacy payment just because its stored status was changed.
    return snapshot?.chargeMode !== jtFreightChargeMode && snapshot?.chargeMode !== "GOODS_ONLY" &&
      order.payment?.amountCents === order.totalCents && Number.isSafeInteger(order.totalCents) && order.totalCents > 0;
  }
  if (![order.subtotalCents, order.shippingCents, order.discountCents, order.totalCents].every(Number.isSafeInteger) ||
      order.subtotalCents < 1 || order.discountCents < 0 || order.discountCents > order.subtotalCents ||
      order.totalCents < 1) return false;
  if (isCollectionStatus(order.shippingQuoteStatus)) {
    return snapshot?.chargeMode === "GOODS_ONLY" && snapshot.deliveryMode === order.shippingQuoteStatus &&
      snapshot.goodsCents === order.subtotalCents && snapshot.collectedOnWebsiteCents === 0 &&
      order.shippingCents === 0 && order.subtotalCents - order.discountCents === order.totalCents &&
      order.payment?.amountCents === order.totalCents;
  }
  return snapshot?.chargeMode === jtFreightChargeMode && snapshot.goodsCents === order.subtotalCents &&
    // Legacy snapshots predate the collected amount. A conflicting value must never be ignored.
    (snapshot.collectedOnWebsiteCents === order.shippingCents ||
      (!("collectedOnWebsiteCents" in snapshot) && !("policyVersion" in snapshot))) &&
    snapshot.freightAmountCents === order.shippingCents && order.shippingCents > 0 &&
    order.subtotalCents - order.discountCents + order.shippingCents === order.totalCents &&
    order.payment?.amountCents === order.totalCents;
}

export function isSeparateFreight(order: { shippingQuoteStatus: string }) {
  return order.shippingQuoteStatus === separateFreightStatus;
}

export function hasAcceptedSeparateFreight(value: unknown): value is true {
  return value === true;
}

// Zero is the amount collected for freight on the website, not a free-delivery quote.
// Existing orders retain their original shipping amount and payment total.
export function separateFreightForOrder(acceptedAt = new Date()) {
  return {
    method: "PADRAO" as const,
    shippingCents: 0,
    carrier: null,
    service: null,
    serviceLabel: "Entrega com frete cobrado separadamente",
    rateId: null,
    zone: null,
    city: null,
    weightGrams: 0,
    estimate: "Prazo a combinar com o atendimento",
    status: separateFreightStatus,
    message: separateFreightNotice,
    snapshot: {
      policyVersion: "separate-freight-2026-09-25",
      method: "PADRAO",
      chargeMode: "OUTSIDE_WEBSITE",
      freightAmountCents: null,
      collectedOnWebsiteCents: 0,
      customerAccepted: true,
      acceptedAt: acceptedAt.toISOString(),
      requiresFreightApproval: true,
      notice: separateFreightNotice
    }
  };
}
