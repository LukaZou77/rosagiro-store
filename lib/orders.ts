import { rateForCep, type ApprovedRate } from "@/lib/proposal-freight";
import { reviewProposal } from "@/lib/proposal-store";
import { isProposalToken } from "@/lib/proposal-core";
import { productDisplayName } from "@/lib/display-text";
import "server-only";

import { boxParent, choiceUnit, hasReferenceBoxes, resolveBox } from "@/lib/catalog-boxes";
import { randomInt } from "node:crypto";
import { invalidBrazilianDocumentMessage, parseBrazilianDocument } from "@/lib/brazilian-document";
import type { CheckoutAttempt } from "@/lib/checkout-attempt";
import { checkoutOrderSelect, runCheckoutCreation } from "@/lib/checkout-idempotency";
import { createOrderNotificationSafely } from "@/lib/admin-notifications";
import { cleanCustomerName, normalizeBrazilWhatsapp, upsertCustomerFromContact } from "@/lib/customers";
import { prisma } from "@/lib/db";
import { deriveBuyerPaymentAdjustment } from "@/lib/buyer-payment-adjustment";
import { isMercadoPagoRecheckCandidate } from "@/lib/mercado-pago-recheck";
import { validateCheckoutAddress } from "@/lib/google-address";
import { discountCents, money, totalCents } from "@/lib/money";
import {
  canConfirmManualPayment,
  canConfirmSimulatedPayment,
  isMercadoPagoMode,
  isPaymentMethod,
  isPaymentConfirmed,
  paymentModeForEnvironment,
  simulatedPaymentConfirmedStatus,
  simulatedPaymentEnabled,
  simulatedPaymentPendingStatus,
  type PaymentMethodValue
} from "@/lib/payments";
import { recordCreatedOrderProductMetrics, recordPaidOrderProductMetrics } from "@/lib/product-daily-metrics";
import {
  productWholesalePackagePieces,
  productWholesalePackagePriceCents,
  productWholesaleOrderQuantityLimit
} from "@/lib/product-wholesale";
import { isProductStockConsultationRequired } from "@/lib/source-catalog-product";
import {
  hasAcceptedSeparateFreight, hasConsistentFreightTotal, jtFreightForOrder, jtFreightReviewNotice,
  collectionForOrder, isCollectionStatus, matchesDeliveryCep, separateFreightForOrder, type DeliveryMode, type ReviewedFreight
} from "@/lib/freight-policy";
import { profilesFor, type Profiles } from "@/lib/jt-profiles";
import { allowsJtDemoPayment, releaseUnavailable, isJtCheckoutEnabled, isJtDemoDatabase, quoteJtFreight } from "@/lib/jt-freight";
import { getPublicPixPaymentAccount, getStoreProfile } from "@/lib/store-profile";
import { siteConfig } from "@/lib/site-config";
import {
  MAX_WHOLESALE_LINE_QUANTITY,
  MAX_WHOLESALE_ORDER_TOTAL_CENTS,
  checkoutPriceChangedNotice,
  wholesaleMinimumRemainingCents,
  wholesaleOrderTotalLimitNotice,
  wholesaleReferenceUnitPriceCents
} from "@/lib/wholesale-order";
import type { OrderAttribution } from "@/lib/commerce-analytics";
import type { Prisma } from "@/src/generated/prisma/client";

export type CartInput = {
  slug: string;
  quantity: number;
};

export type CheckoutInput = {
  proposalToken?: string;
  items: CartInput[];
  reviewedSubtotalCents: number;
  customer: {
    name: string;
    email: string;
    phone: string;
    cpf: string;
  };
  address: {
    cep: string;
    state: string;
    city: string;
    district: string;
    street: string;
    number: string;
    complement?: string;
  };
  deliveryMode?: DeliveryMode;
  freightSeparateAccepted?: true;
  freight?: ReviewedFreight;
  paymentMethod: PaymentMethodValue;
  attribution?: OrderAttribution;
};

export class OrderError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

function digits(value: string) {
  return value.replace(/\D/g, "");
}

function cleanText(value: unknown) {
  return String(value || "").trim();
}

function cleanAttributionValue(value: unknown) {
  const normalized = cleanText(value).slice(0, 180);
  return /^[a-zA-Z0-9._~%+=:@/-]+$/.test(normalized) ? normalized || null : null;
}

function parseAttribution(value: unknown): OrderAttribution {
  const raw = value as Partial<OrderAttribution> | null;
  return {
    gclid: cleanAttributionValue(raw?.gclid) || undefined,
    gbraid: cleanAttributionValue(raw?.gbraid) || undefined,
    wbraid: cleanAttributionValue(raw?.wbraid) || undefined,
    utmSource: cleanAttributionValue(raw?.utmSource) || undefined,
    utmMedium: cleanAttributionValue(raw?.utmMedium) || undefined,
    utmCampaign: cleanAttributionValue(raw?.utmCampaign) || undefined,
    utmTerm: cleanAttributionValue(raw?.utmTerm) || undefined,
    utmContent: cleanAttributionValue(raw?.utmContent) || undefined
  };
}

function readCheckoutQuantity(value: unknown) {
  const quantity = typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value) : value;
  return typeof quantity === "number" && Number.isSafeInteger(quantity) &&
    quantity > 0 && quantity <= MAX_WHOLESALE_LINE_QUANTITY ? quantity : null;
}

function reviewedDelivery(data: Partial<CheckoutInput>, cep: string, creating = false) {
  if (releaseUnavailable()) {
    throw new OrderError("Não foi possível confirmar a entrega. Atualize a página ou fale com o atendimento.", 503);
  }
  if (!allowsJtDemoPayment(data.paymentMethod)) {
    throw new OrderError("Somente o pagamento simulado está disponível nesta demonstração.", 403);
  }
  if ("separateFreightAccepted" in data) throw new OrderError("Confira a forma de entrega selecionada.", 422);
  if (isJtCheckoutEnabled()) {
    if (isCollectionStatus(data.deliveryMode)) {
      if (data.freight !== undefined || data.freightSeparateAccepted !== undefined) {
        throw new OrderError("Confira a forma de retirada. O pagamento no site inclui somente os produtos.", 422);
      }
      return { deliveryMode: data.deliveryMode };
    }
    if (data.deliveryMode !== undefined && data.deliveryMode !== "JT") {
      throw new OrderError("Escolha uma forma de entrega válida.", 422);
    }
    if (data.freightSeparateAccepted !== undefined || !matchesDeliveryCep(data.freight, cep)) {
      throw new OrderError(jtFreightReviewNotice, 422);
    }
    const { freteCentavos, prazoDias } = data.freight;
    return { deliveryMode: "JT" as const, freight: { cep: digits(cep), freteCentavos, prazoDias } };
  }
  if (data.deliveryMode !== undefined || data.freight !== undefined || !hasAcceptedSeparateFreight(data.freightSeparateAccepted)) {
    throw new OrderError(creating
      ? "Confirme que o frete será combinado e pago separadamente, fora do site."
      : "Confirme que o frete não está incluído e será combinado e pago separadamente, fora do site. Se necessário, atualize a página de pagamento.");
  }
  return { freightSeparateAccepted: true as const };
}

async function quoteReviewedFreight(reviewed: ReviewedFreight, items: CartInput[], goodsCents: number, profiles: Profiles | null | undefined, manual?: ApprovedRate | null) {
  const quote = manual ? rateForCep(manual, reviewed.cep) : await quoteJtFreight({ cep: reviewed.cep, items, goodsCents, profiles }).catch(() => null);
  if (!quote) {
    throw new OrderError("Não foi possível confirmar o frete. Recalcule no carrinho ou fale com o atendimento.", 422);
  }
  if (quote.freteCentavos !== reviewed.freteCentavos || quote.prazoDias !== reviewed.prazoDias) {
    throw new OrderError(jtFreightReviewNotice, 422);
  }
  const result = jtFreightForOrder(reviewed, goodsCents);
  return manual ? {
    ...result, snapshot: { ...result.snapshot, source: "assisted_confirmation",
      confirmedAt: manual.confirmedAt.toISOString(), validUntil: manual.validUntil.toISOString() }
  } : result;
}

export function parseCheckoutPayload(payload: unknown): CheckoutInput {
  const data = (payload && typeof payload === "object" ? payload : {}) as Partial<CheckoutInput>;
  const itemsBySlug = new Map<string, CartInput>();
  if (Array.isArray(data.items)) {
    for (const item of data.items) {
      const slug = typeof item?.slug === "string" ? item.slug.trim() : "";
      const quantity = readCheckoutQuantity(item?.quantity);
      if (!slug || quantity === null) {
        throw new OrderError("Revise os itens do carrinho. Cada produto deve ter uma quantidade inteira positiva dentro do limite aceito.");
      }
      const totalQuantity = (itemsBySlug.get(slug)?.quantity ?? 0) + quantity;
      if (totalQuantity > MAX_WHOLESALE_LINE_QUANTITY) {
        throw new OrderError("A quantidade de um produto ultrapassa o limite aceito no site.");
      }
      itemsBySlug.set(slug, { slug, quantity: totalQuantity });
    }
  }
  const items = Array.from(itemsBySlug.values());

  const phone = cleanText(data.customer?.phone);
  const normalizedPhone = normalizeBrazilWhatsapp(phone);
  const customer = {
    name: cleanCustomerName(cleanText(data.customer?.name)),
    email: cleanText(data.customer?.email).toLowerCase(),
    phone: normalizedPhone?.whatsapp || phone
  };

  const address = {
    cep: cleanText(data.address?.cep),
    state: cleanText(data.address?.state).toUpperCase(),
    city: cleanText(data.address?.city),
    district: cleanText(data.address?.district),
    street: cleanText(data.address?.street),
    number: cleanText(data.address?.number),
    complement: cleanText(data.address?.complement)
  };

  const delivery = reviewedDelivery(data, address.cep);
  const rawPaymentMethod = cleanText((data as Partial<CheckoutInput>).paymentMethod).toUpperCase();
  if (!isPaymentMethod(rawPaymentMethod)) {
    throw new OrderError("Escolha uma forma de pagamento válida.");
  }
  const paymentMethod = rawPaymentMethod;
  const attribution = parseAttribution(data.attribution);

  if (!items.length) throw new OrderError("Seu carrinho está vazio.");
  if (!customer.name || !customer.email || !customer.phone) {
    throw new OrderError("Preencha todos os dados de contato.");
  }
  if (customer.name.length < 2) throw new OrderError("Informe seu nome ou razão social para continuar.");
  if (customer.name.length > 80) throw new OrderError("Use até 80 caracteres para o nome ou razão social.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email)) {
    throw new OrderError("Informe um e-mail válido.");
  }
  const document = parseBrazilianDocument(data.customer?.cpf);
  if (!document) throw new OrderError(invalidBrazilianDocumentMessage);
  if (!normalizedPhone) throw new OrderError("WhatsApp deve ser do Brasil e ter DDD.");
  if (digits(address.cep).length !== 8) throw new OrderError("CEP deve ter 8 dígitos.");
  if (!address.state || !address.city || !address.district || !address.street || !address.number) {
    throw new OrderError("Preencha todos os dados de endereço.");
  }
  const { reviewedSubtotalCents } = data;
  if (typeof reviewedSubtotalCents !== "number" || !Number.isSafeInteger(reviewedSubtotalCents) ||
      reviewedSubtotalCents <= 0 || reviewedSubtotalCents > MAX_WHOLESALE_ORDER_TOTAL_CENTS) {
    throw new OrderError("Atualize a página do checkout e confira o total antes de finalizar.");
  }
  if ("proposalToken" in data && !isProposalToken(data.proposalToken)) throw new OrderError("Proposta inválida.", 400);
  return { ...(data.proposalToken ? {proposalToken:data.proposalToken} : {}), items, reviewedSubtotalCents, customer: { ...customer, cpf: document.number }, address, ...delivery, paymentMethod, attribution };
}

function makeOrderNumber() {
  const stamp = Date.now().toString(36).toUpperCase();
  const suffix = randomInt(1000, 9999);
  return `RG-${stamp}-${suffix}`;
}

async function reviewCatalogLines(tx: Prisma.TransactionClient, input:CheckoutInput) {
  const slugs = [...new Set(input.items.map((item) => boxParent(item.slug)))];
  // Prisma reads sibling includes concurrently. Keep one include and await the
  // other batches separately on the checkout transaction's single pg connection.
  const products = await tx.product.findMany({
    where: { slug: { in: slugs }, active: true, deletedAt: null },
    include: {
      skus: { orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }
    }
  });
  const brands = await tx.brand.findMany({
    where: { id: { in: [...new Set(products.map((product) => product.brandId))] } },
    select: { id: true, name: true }
  });
  const inventories = await tx.inventory.findMany({
    where: { productId: { in: products.map((product) => product.id) } },
    select: { productId: true, quantity: true }
  });
  const brandById = new Map(brands.map((brand) => [brand.id, brand]));
  const inventoryByProduct = new Map(inventories.map((row) => [row.productId, row]));
  const productBySlug = new Map(products.map((product) => {
    const brand = brandById.get(product.brandId);
    if (!brand) throw new Error("Checkout product brand unavailable.");
    return [product.slug, { ...product, brand, inventory: inventoryByProduct.get(product.id) ?? null }];
  }));

  const lines = input.items.map((item) => {
    const resolved = resolveBox(item.slug, productBySlug.get(boxParent(item.slug)));
    const product = resolved?.product;
    if (!product) throw new OrderError("Um produto do carrinho não está mais disponível.");
    const displayName = productDisplayName(product.name, product.brand.name);
    if (!resolved.sku && hasReferenceBoxes(product.slug)) {
      throw new OrderError("Escolha uma referência disponível na página do produto.");
    }
    if (isProductStockConsultationRequired(product)) {
      throw new OrderError(`${displayName}: confirme estoque, preço e embalagem pelo WhatsApp antes de finalizar.`);
    }
    const packagePieces = productWholesalePackagePieces(product);
    if (!packagePieces) {
      throw new OrderError(`${displayName}: confirme a embalagem fechada pelo WhatsApp antes de finalizar.`);
    }
    if (!Number.isInteger(item.quantity) || item.quantity <= 0 || item.quantity % packagePieces !== 0) {
      if (choiceUnit(product.slug) === "lote") {
        throw new OrderError(`${displayName} é vendido em lotes de ${packagePieces} unidades da mesma referência.`);
      }
      throw new OrderError(`${displayName} é vendido em embalagem fechada com ${packagePieces} unidades.`);
    }
    if (productWholesaleOrderQuantityLimit(product) < item.quantity) {
      throw new OrderError(`${displayName} não tem estoque suficiente de embalagens completas para esta quantidade.`);
    }
    const packagePriceCents = productWholesalePackagePriceCents(product);
    if (!packagePriceCents) {
      throw new OrderError(`${displayName}: confirme o valor da embalagem pelo WhatsApp antes de finalizar.`);
    }
    const packageCount = item.quantity / packagePieces;
    return {
      product,
      sku: resolved.sku,
      quantity: item.quantity,
      packagePieces,
      packageCount,
      packagePriceCents,
      priceCents: wholesaleReferenceUnitPriceCents(packagePriceCents, packagePieces),
      lineTotalCents: packagePriceCents * packageCount
    };
  });

  return {
    manualFreight: null,
    profiles: profilesFor(input.items, productBySlug),
    orderLines: lines.map((line) => ({
      productId: line.product.id,
      productSkuId: line.sku?.id ?? null,
      productSlug: line.product.slug,
      productName: line.product.name,
      productBrand: line.product.brand.name,
      productImage: line.product.image,
      productSkuName: line.sku?.name ?? null,
      productSkuCode: line.sku?.code ?? null,
      unitPriceCents: line.priceCents,
      quantity: line.quantity,
      packagePieces: line.packagePieces,
      packageCount: line.packageCount,
      packagePriceCents: line.packagePriceCents,
      lineTotalCents: line.lineTotalCents
    }))
  };
}

export async function createOrder(input: CheckoutInput, attempt: CheckoutAttempt) {
  // External/cache lookups must not hold a database transaction connection.
  const addressMatch = await validateCheckoutAddress(input.address);
  const gatewayPayment = isMercadoPagoMode(paymentModeForEnvironment()) &&
    (input.paymentMethod === "PIX" || input.paymentMethod === "CREDIT_CARD");
  const pixAccount = input.paymentMethod === "PIX" && !gatewayPayment ? getPublicPixPaymentAccount(await getStoreProfile()) : null;
  const result = await runCheckoutCreation(attempt, async (tx) => {
  const { deliveryMode, freight } = reviewedDelivery(input, input.address.cep, true);
  const reviewed = input.proposalToken
    ? await reviewProposal(input.proposalToken, input.items, input.reviewedSubtotalCents, tx)
    : await reviewCatalogLines(tx, input);
  if (!reviewed) throw new OrderError("Esta proposta não está disponível para pagamento. Solicite uma revisão ao atendimento.", 409);
  if (reviewed.manualFreight && !freight) {
    throw new OrderError("Esta proposta inclui entrega no CEP combinado. Solicite uma revisão ao atendimento.", 422);
  }
  const lines = reviewed.orderLines;
  const subtotal = lines.reduce((sum, line) => sum + line.lineTotalCents, 0);
  if (subtotal > MAX_WHOLESALE_ORDER_TOTAL_CENTS) throw new OrderError(wholesaleOrderTotalLimitNotice);
  if (subtotal !== input.reviewedSubtotalCents) throw new OrderError(checkoutPriceChangedNotice, 422);
  const remainingToMinimum = wholesaleMinimumRemainingCents(subtotal, siteConfig.wholesale.minimumOrderCents);
  if (remainingToMinimum > 0) {
    throw new OrderError(
      `O pedido mínimo para atacado é ${money(siteConfig.wholesale.minimumOrderCents)}. Adicione mais ${money(remainingToMinimum)} para continuar.`
    );
  }
  const discount = discountCents();
  // All keys (including #ref-* choices), pack sizes and quantities passed resolveBox above.
  // Only the winning attempt can reprice. Replays use the saved quote and payment.
  const shippingQuote = freight
    ? await quoteReviewedFreight(freight, input.items, subtotal, reviewed.profiles, reviewed.manualFreight)
    : isCollectionStatus(deliveryMode) ? collectionForOrder(deliveryMode, subtotal) : separateFreightForOrder();
  const total = totalCents(subtotal, discount, shippingQuote.shippingCents);
  if (total > MAX_WHOLESALE_ORDER_TOTAL_CENTS) throw new OrderError(wholesaleOrderTotalLimitNotice);
  const customer = await upsertCustomerFromContact(input.customer.name, input.customer.phone, tx);

  const order = await tx.order.create({
    data: {
      customerId: customer.id,
      orderNumber: makeOrderNumber(),
      checkoutAttemptId: attempt.id,
      checkoutRequestHash: attempt.requestHash,
      customerName: input.customer.name,
      customerEmail: input.customer.email,
      customerPhone: input.customer.phone,
      customerCpf: input.customer.cpf,
      cep: input.address.cep,
      state: input.address.state,
      city: input.address.city,
      district: input.address.district,
      street: input.address.street,
      number: input.address.number,
      complement: input.address.complement || null,
      addressMatchStatus: addressMatch.status,
      addressMatchProvider: addressMatch.provider,
      addressMatchFormatted: addressMatch.formattedAddress,
      addressMatchPlaceId: addressMatch.placeId,
      addressMatchGranularity: addressMatch.granularity,
      addressLatitude: addressMatch.latitude,
      addressLongitude: addressMatch.longitude,
      addressMatchMessage: addressMatch.message,
      addressMatchCheckedAt: addressMatch.checkedAt,
      shippingMethod: shippingQuote.method,
      shippingCarrier: shippingQuote.carrier,
      shippingService: shippingQuote.service,
      shippingServiceLabel: shippingQuote.serviceLabel,
      shippingRateId: shippingQuote.rateId,
      shippingZone: shippingQuote.zone,
      shippingCity: shippingQuote.city,
      shippingWeightGrams: shippingQuote.weightGrams,
      shippingEstimate: shippingQuote.estimate,
      shippingQuoteStatus: shippingQuote.status,
      ...(freight || isCollectionStatus(deliveryMode) ? { separateFreightProgress: "NOT_REQUIRED" as const } : {}),
      shippingQuoteMessage: shippingQuote.message,
      shippingQuoteSnapshot: shippingQuote.snapshot,
      subtotalCents: subtotal,
      discountCents: discount,
      shippingCents: shippingQuote.shippingCents,
      totalCents: total,
      gclid: input.attribution?.gclid || null,
      gbraid: input.attribution?.gbraid || null,
      wbraid: input.attribution?.wbraid || null,
      utmSource: input.attribution?.utmSource || null,
      utmMedium: input.attribution?.utmMedium || null,
      utmCampaign: input.attribution?.utmCampaign || null,
      utmTerm: input.attribution?.utmTerm || null,
      utmContent: input.attribution?.utmContent || null,
      items: {
        create: lines
      },
      payment: {
        create: {
          method: input.paymentMethod,
          provider: gatewayPayment ? "MERCADO_PAGO" : "SIMULATED",
          amountCents: total,
          providerStatus: gatewayPayment ? "initialization_pending" : pixAccount ? "manual_pix_pending" : input.paymentMethod === "SIMULATED" && simulatedPaymentEnabled() ? simulatedPaymentPendingStatus : null,
          providerStatusDetail: pixAccount ? "Aguardando comprovante Pix pelo atendimento." : null,
          providerPayload: pixAccount ? (pixAccount satisfies Prisma.InputJsonValue) : undefined
        }
      }
    },
    select: checkoutOrderSelect
  });
  if (input.proposalToken) {
    // Roll back the entire transaction (including the newly created order) on a lost claim.
    if (reviewed.manualFreight && reviewed.manualFreight.validUntil.getTime() <= Date.now()) {
      // Throw through the transaction, rolling back order creation if the deadline passed during the write.
      throw new Error("Freight approval expired during checkout");
    }
    const claimed = await tx.assistedProposal.updateMany({
      where:{token:input.proposalToken,enabled:true,revokedAt:null,orderNumber:null,expiresAt:{gt:new Date()}},
      data:{orderNumber:order.orderNumber}
    });
    if (claimed.count !== 1) throw new Error("Proposal claim failed");
  }
  return order;
  }, (error) => error instanceof OrderError ? { message: error.message, status: error.status } : null);
  if (result.created) {
    await createOrderNotificationSafely("NEW_ORDER", result.order);
    await recordCreatedOrderProductMetrics(result.order.id).catch(() => undefined);
  }
  return result.order;
}

type MercadoPagoConfirmation = {
  source: "mercado_pago";
  provider: "MERCADO_PAGO";
  providerPaymentId: string;
  providerExternalReference: string;
  providerStatus: "approved";
  providerStatusDetail?: string | null;
  providerPayload?: Prisma.InputJsonValue;
  lastWebhookAt?: Date;
  verifiedTotalCents: number;
  approvedOnly?: true;
  paidAt?: Date;
};

type PaymentConfirmation = MercadoPagoConfirmation | { source: "manual" } | { source: "simulation" };

export async function markOrderPaid(orderNumber: string, confirmation: PaymentConfirmation) {
  if (isJtDemoDatabase() && (confirmation.source !== "simulation" || !allowsJtDemoPayment("SIMULATED"))) {
    throw new OrderError("Somente o pagamento simulado está disponível nesta demonstração.", 403);
  }
  if (confirmation.source === "simulation" && !simulatedPaymentEnabled()) {
    throw new OrderError("Pagamento simulado não está disponível neste ambiente.", 403);
  }
  const { order, newlyPaid } = await prisma.$transaction(async (tx) => {
    // Order status and payment evidence share the same lock across all confirmation paths.
    await tx.$queryRaw`SELECT id FROM "Order" WHERE "orderNumber" = ${orderNumber} FOR UPDATE`;
    const recheck = confirmation.source === "mercado_pago" && confirmation.approvedOnly;
    if (confirmation.source === "mercado_pago") {
      await tx.$queryRaw`SELECT id FROM "Payment" WHERE "orderId" =
        (SELECT id FROM "Order" WHERE "orderNumber" = ${orderNumber}) FOR UPDATE`;
    }
    const order = await tx.order.findUnique({
      where: { orderNumber },
      include: { items: true, payment: true }
    });
    if (!order) throw new OrderError("Pedido não encontrado.", 404);
    const payment = order.payment;
    if (!payment) throw new OrderError("Pagamento do pedido não encontrado.", 404);
    if (!hasConsistentFreightTotal(order)) {
      throw new OrderError("O valor do pedido com frete precisa ser conferido pelo atendimento.", 409);
    }
    if (confirmation.source === "manual" && !canConfirmManualPayment(payment)) {
      throw new OrderError("Este pedido exige a confirmação pelo provedor de pagamento.", 403);
    }
    if (confirmation.source === "simulation" && !canConfirmSimulatedPayment(payment)) {
      throw new OrderError("Este pedido não está habilitado para testes de pagamento.", 403);
    }
    if (confirmation.source === "mercado_pago") {
      // The provider read happens outside the transaction. A recalculated order can
      // be internally consistent and still differ from the amount actually captured.
      if (payment.provider !== "MERCADO_PAGO" || confirmation.providerExternalReference !== order.orderNumber ||
          !Number.isSafeInteger(confirmation.verifiedTotalCents) || confirmation.verifiedTotalCents < 1 ||
          order.totalCents !== confirmation.verifiedTotalCents || payment.amountCents !== confirmation.verifiedTotalCents) {
        throw new OrderError("O valor ou a referência do pagamento precisa de conferência.", 409);
      }
      const adjustment = await tx.paymentReviewIssue.findFirst({
        where: recheck ? { orderId: order.id } :
          { orderId: order.id, kind: { in: ["PAYMENT_DISPUTE", "AMOUNT_MISMATCH"] }, providerPaymentId: confirmation.providerPaymentId },
        select: { id: true }
      });
      if (recheck && (!confirmation.paidAt ||
          confirmation.paidAt.getTime() < order.createdAt.getTime() ||
          !isMercadoPagoRecheckCandidate({ ...order, paymentReviewIssues: adjustment ? [adjustment] : [] },
            confirmation.providerPaymentId))) {
        throw new OrderError("A situação do pedido mudou. Confira o pagamento antes de prosseguir.", 409);
      }
      if (adjustment || (payment.providerPaymentId === confirmation.providerPaymentId &&
          deriveBuyerPaymentAdjustment({ payment }))) {
        throw new OrderError("Pagamento com ocorrência registrada no Mercado Pago; revisão necessária.");
      }
    }

    const alreadyConfirmed = confirmation.source === "simulation"
      ? payment.status === "PAID" && Boolean(payment.paidAt) && payment.providerStatus === simulatedPaymentConfirmedStatus
      : isPaymentConfirmed(payment.status, payment.paidAt, payment.providerStatus);
    if (order.status === "CANCELED" && !alreadyConfirmed) throw new OrderError("Este pedido está cancelado.");

    let paymentData: Prisma.PaymentUpdateInput = {};
    if (confirmation.source === "mercado_pago" && (!alreadyConfirmed || (
      payment.provider === "MERCADO_PAGO" && payment.providerPaymentId === confirmation.providerPaymentId
    ))) {
      // A second approval can omit the tender. Keep the original captured
      // receipt together with its paidAt, after checking amounts and holds.
      const hasTender = (value: unknown) => !!value && typeof value === "object" &&
        "payment_method_id" in value && typeof value.payment_method_id === "string" && !!value.payment_method_id &&
        "payment_type_id" in value && typeof value.payment_type_id === "string" && !!value.payment_type_id;
      const keepReceipt = alreadyConfirmed && payment.providerStatus === "approved" &&
        payment.providerStatusDetail === "accredited" && hasTender(payment.providerPayload) &&
        !hasTender(confirmation.providerPayload);
      paymentData = keepReceipt ? { lastWebhookAt: confirmation.lastWebhookAt } : {
        provider: confirmation.provider,
        providerPaymentId: confirmation.providerPaymentId,
        providerExternalReference: confirmation.providerExternalReference,
        providerStatus: confirmation.providerStatus,
        providerStatusDetail: confirmation.providerStatusDetail,
        providerPayload: confirmation.providerPayload,
        lastWebhookAt: confirmation.lastWebhookAt,
        syncError: null
      };
    } else if (confirmation.source === "manual" && !alreadyConfirmed) {
      const isPix = payment.method === "PIX";
      paymentData = {
        providerPaymentId: `manual-${isPix ? "pix" : "transfer"}-${orderNumber}`,
        providerExternalReference: orderNumber,
        providerStatus: isPix ? "manual_pix_confirmed" : "manual_transfer_confirmed",
        providerStatusDetail: isPix ? "Recebimento do Pix conferido no admin." : "Recebimento da transferência conferido no admin.",
        syncError: null
      };
    } else if (confirmation.source === "simulation" && !alreadyConfirmed) {
      paymentData = { providerStatus: simulatedPaymentConfirmedStatus, syncError: null };
    }

    if (!alreadyConfirmed) {
      paymentData.status = "PAID";
      paymentData.paidAt = (confirmation.source === "mercado_pago" && confirmation.paidAt) || new Date();
    }
    if (Object.keys(paymentData).length) {
      await tx.payment.update({ where: { orderId: order.id }, data: paymentData });
    }
    if (order.status === "PENDING_PAYMENT") {
      await tx.order.update({ where: { id: order.id }, data: { status: "PAID" } });
    }
    return {
      order: await tx.order.findUniqueOrThrow({
        where: { id: order.id },
        include: { items: true, payment: true }
      }),
      newlyPaid: !alreadyConfirmed && confirmation.source !== "simulation"
    };
  });

  if (newlyPaid) {
    await createOrderNotificationSafely("ORDER_PAID", order);
    await recordPaidOrderProductMetrics(order.id).catch(() => undefined);
  }
  return order;
}

export async function simulatePayment(orderNumber: string) {
  return markOrderPaid(orderNumber, { source: "simulation" });
}
