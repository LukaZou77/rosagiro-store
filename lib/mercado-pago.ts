import "server-only";

import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { parseBrazilianDocument } from "@/lib/brazilian-document";
import { prisma } from "@/lib/db";
import { legacyReceipt, rejectedNoticePrefix } from "@/lib/mercado-pago-notice";
import { externalReceipt, missingPaymentField, noteRecovery, recordNoticeCheck, reportNotice, unlinkedCardValidation } from "@/lib/mercado-pago-notice-check";
import { hasConsistentFreightTotal, isSeparateFreight, jtFreightChargeMode, jtFreightStatus, separateFreightNotice } from "@/lib/freight-policy";
import { OrderError, markOrderPaid } from "@/lib/orders";
import { allowsJtDemoPayment, isJtDemoDatabase } from "@/lib/jt-freight";
import { isMercadoPagoProcessingStatus, mercadoPagoCheckoutUrl, mercadoPagoPaymentHold } from "@/lib/mercado-pago-checkout-url";
import { verifyMercadoPagoPaymentEvidence } from "@/lib/mercado-pago-payment-evidence";
import { buyerPaymentAdjustmentSelect, deriveBuyerPaymentAdjustment } from "@/lib/buyer-payment-adjustment";
import { hasMercadoPagoRefundEvidence, isVerifiedPaymentReviewIdentity, recordPaymentReviewIssues, type ReviewPaymentIdentity } from "@/lib/record-payment-review-issue";
import { isMercadoPagoMode, paymentModeForEnvironment, type PaymentMethodValue, type MercadoPagoMode } from "@/lib/payments";
import { configuredMercadoPagoInstallments, getStoreProfile } from "@/lib/store-profile";
import type { Prisma } from "@/src/generated/prisma/client";

const MERCADO_PAGO_API_BASE = "https://api.mercadopago.com";

type PaymentStartResult = {
  orderNumber: string;
  redirectTo: string;
  provider: "SIMULATED" | "MERCADO_PAGO";
  external: boolean;
  firstHandoff?: boolean;
};

type MercadoPagoPreferenceResponse = {
  id?: string;
  init_point?: string;
  sandbox_init_point?: string;
};

type MercadoPagoPaymentResponse = {
  id?: string | number;
  status?: string;
  status_detail?: string;
  external_reference?: string;
  transaction_amount?: number;
  date_approved?: string | null;
  payment_method_id?: string;
  payment_type_id?: string;
};

type MercadoPagoWebhookPayload = {
  id?: string | number;
  type?: string;
  action?: string;
  live_mode?: boolean;
  data?: {
    id?: string | number;
  };
};

export class MercadoPagoError extends Error {
  constructor(message: string, public status = 502) {
    super(message);
  }
}

// The signed payment has already been classified and reported by payment ID.
export class ReportedNoticeError extends MercadoPagoError {}

function cleanText(value: unknown) {
  return String(value || "").trim();
}

function digits(value: string | null | undefined) {
  return String(value || "").replace(/\D/g, "");
}

function centsToAmount(cents: number) {
  return Number((cents / 100).toFixed(2));
}

function amountToCents(value: unknown) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return null;
  return Math.round(amount * 100);
}

function toJsonValue(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value ?? {})) as Prisma.InputJsonValue;
}

function splitName(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return {
    firstName: parts[0] || name,
    lastName: parts.slice(1).join(" ")
  };
}

function splitPhone(phone: string) {
  const onlyDigits = digits(phone);
  return {
    areaCode: onlyDigits.slice(0, 2),
    number: onlyDigits.slice(2)
  };
}

function siteUrl() {
  const raw = cleanText(process.env.NEXT_PUBLIC_SITE_URL).replace(/\/+$/, "");
  if (!raw) return "";
  try {
    return new URL(raw).origin;
  } catch {
    return "";
  }
}

export function shouldUseMercadoPago(method: PaymentMethodValue | string | null | undefined) {
  return method === "PIX" || method === "CREDIT_CARD";
}

function currentPaymentMode() {
  return paymentModeForEnvironment();
}

function unavailablePaymentMessage() {
  return "Pagamento temporariamente indisponível. Fale com o atendimento para finalizar seu pedido.";
}

export function mercadoPagoReady() {
  if (isJtDemoDatabase()) return false;
  const mode = currentPaymentMode();
  return (
    isMercadoPagoMode(mode) &&
    Boolean(cleanText(process.env.MERCADO_PAGO_ACCESS_TOKEN)) &&
    Boolean(siteUrl()) &&
    (mode !== "mercado_pago_live" || Boolean(cleanText(process.env.MERCADO_PAGO_WEBHOOK_SECRET)))
  );
}

export function mercadoPagoConfig(): { accessToken: string; publicUrl: string; mode: MercadoPagoMode } {
  if (isJtDemoDatabase()) throw new MercadoPagoError(unavailablePaymentMessage(), 503);
  const mode = currentPaymentMode();
  const accessToken = cleanText(process.env.MERCADO_PAGO_ACCESS_TOKEN);
  const publicUrl = siteUrl();
  const webhookSecret = cleanText(process.env.MERCADO_PAGO_WEBHOOK_SECRET);
  if (!isMercadoPagoMode(mode) || !accessToken || !publicUrl || (mode === "mercado_pago_live" && !webhookSecret)) {
    throw new MercadoPagoError(unavailablePaymentMessage(), 503);
  }
  return { accessToken, publicUrl, mode };
}

function localPaymentResult(orderNumber: string): PaymentStartResult {
  return {
    orderNumber,
    redirectTo: `/pagamento-simulado/${orderNumber}`,
    provider: "SIMULATED",
    external: false
  };
}

function canStartOrderPayment(order: {
  status: string;
  payment: {
    status: string;
    paidAt: Date | null;
    provider: string;
    providerStatus?: string | null;
    providerPaymentId?: string | null;
  } | null;
} | null) {
  return order?.status === "PENDING_PAYMENT" && order.payment !== null &&
    order.payment.status !== "PAID" && !order.payment.paidAt && !mercadoPagoPaymentHold(order.payment);
}

export function assertPaymentCanStart(method: PaymentMethodValue | string | null | undefined) {
  if (!allowsJtDemoPayment(method)) throw new MercadoPagoError(unavailablePaymentMessage(), 403);
  const mode = currentPaymentMode();
  if (method === "CREDIT_CARD" && !isMercadoPagoMode(mode)) {
    throw new MercadoPagoError(unavailablePaymentMessage(), 503);
  }
  if (!shouldUseMercadoPago(method) || !isMercadoPagoMode(mode)) return;
  if (!mercadoPagoReady()) {
    throw new MercadoPagoError(unavailablePaymentMessage(), 503);
  }
}

export async function startOrderPayment(orderNumber: string): Promise<PaymentStartResult> {
  const mode = currentPaymentMode();
  const orderQuery = {
    where: { orderNumber },
    include: { payment: true }
  } satisfies Prisma.OrderFindUniqueArgs;
  const order = await prisma.order.findUnique(orderQuery);
  if (!order || !order.payment) throw new MercadoPagoError("Pedido não encontrado.", 404);
  const orderResult: PaymentStartResult = {
    orderNumber,
    redirectTo: `/pedido/${encodeURIComponent(orderNumber)}`,
    provider: order.payment.provider,
    external: false
  };
  if (!canStartOrderPayment(order)) return orderResult;
  if (!hasConsistentFreightTotal(order)) {
    throw new MercadoPagoError("O valor do pedido com frete precisa ser conferido pelo atendimento.", 409);
  }
  assertPaymentCanStart(order.payment.method);
  if (!shouldUseMercadoPago(order.payment.method) || !isMercadoPagoMode(mode)) {
    return localPaymentResult(order.orderNumber);
  }

  if (!mercadoPagoReady()) {
    throw new MercadoPagoError(unavailablePaymentMessage(), 503);
  }

  const existingRedirect =
    mode === "mercado_pago_sandbox"
      ? order.payment.providerSandboxInitPoint || order.payment.providerInitPoint
      : order.payment.providerInitPoint;
  if (order.payment.providerPreferenceId && existingRedirect) {
    return {
      orderNumber: order.orderNumber,
      redirectTo: existingRedirect,
      provider: "MERCADO_PAGO",
      external: true
    };
  }

  const config = mercadoPagoConfig();
  const payerName = splitName(order.customerName);
  const payerPhone = splitPhone(order.customerPhone);
  const payerDocument = parseBrazilianDocument(order.customerCpf);
  // Checkout Pro can collect identification itself. Its preference API does not document
  // alphanumeric CNPJ prefill, so include only validated numeric documents as prefill.
  const identification = payerDocument && (payerDocument.type === "CPF" || !payerDocument.alphanumeric)
    ? { type: payerDocument.type, number: payerDocument.number }
    : undefined;
  const baseOrderUrl = `${config.publicUrl}/pedido/${encodeURIComponent(order.orderNumber)}`;
  const maxInstallments = configuredMercadoPagoInstallments(await getStoreProfile());
  const preferenceBody = {
    items: [
      {
        id: order.orderNumber,
        title: `Pedido RosaGiro ${order.orderNumber}${isSeparateFreight(order) ? " - somente produtos, frete à parte" : ""}`,
        ...(isSeparateFreight(order) ? { description: separateFreightNotice } : {}),
        quantity: 1,
        currency_id: "BRL",
        unit_price: centsToAmount(order.totalCents)
      }
    ],
    payer: {
      name: payerName.firstName,
      surname: payerName.lastName,
      email: order.customerEmail,
      phone: {
        area_code: payerPhone.areaCode,
        number: payerPhone.number
      },
      identification,
      address: {
        zip_code: digits(order.cep),
        street_name: order.street,
        street_number: order.number
      }
    },
    payment_methods: {
      installments: maxInstallments
    },
    back_urls: {
      success: `${baseOrderUrl}?mp=success`,
      pending: `${baseOrderUrl}?mp=pending`,
      failure: `${baseOrderUrl}?mp=failure`
    },
    auto_return: "approved",
    notification_url: `${config.publicUrl}/api/webhooks/mercado-pago`,
    external_reference: order.orderNumber,
    statement_descriptor: "ROSAGIRO",
    metadata: {
      order_number: order.orderNumber,
      payment_method_requested: order.payment.method,
      max_installments: maxInstallments,
      ...(isSeparateFreight(order) ? { freight_charge_mode: "OUTSIDE_WEBSITE" } : {}),
      ...(order.shippingQuoteStatus === jtFreightStatus ? { freight_charge_mode: jtFreightChargeMode } : {})
    }
  };

  // Revalidate the exact amount sent to the provider before sending, while
  // saving and before handing off. Never reopen a checkout for a changed order.
  const expectedCents = order.totalCents;
  const requestedMethod = order.payment.method;
  const samePendingPayment = (current: typeof order | null) => current !== null &&
    canStartOrderPayment(current) && current.totalCents === expectedCents &&
    current.payment?.method === requestedMethod && hasConsistentFreightTotal(current);
  const ready = await prisma.order.findUnique(orderQuery);
  if (!samePendingPayment(ready) || ready?.payment?.providerPreferenceId) return orderResult;
  const response = await fetch(`${MERCADO_PAGO_API_BASE}/checkout/preferences`, {
    method: "POST",
    signal: AbortSignal.timeout(10_000),
    headers: {
      Authorization: `Bearer ${config.accessToken}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(preferenceBody)
  }).catch(async (error: unknown) => {
    if (!canStartOrderPayment(await prisma.order.findUnique(orderQuery))) return null;
    throw error;
  });
  if (!response) return orderResult;
  const payload = (await response.json().catch(() => ({}))) as MercadoPagoPreferenceResponse & Record<string, unknown>;
  const redirectTo =
    config.mode === "mercado_pago_sandbox"
      ? cleanText(payload.sandbox_init_point) || cleanText(payload.init_point)
      : cleanText(payload.init_point);
  const preferenceId = cleanText(payload.id);
  const preferenceError = !response.ok
    ? cleanText(payload.message) || "Não foi possível criar a preferência Mercado Pago."
    : !preferenceId || !redirectTo ? "Mercado Pago não retornou uma URL de checkout." : null;

  const saved = await prisma.$transaction(async (tx) => {
    // Settlement and administrative status changes acquire this same order lock.
    await tx.$queryRaw`SELECT id FROM "Order" WHERE "orderNumber" = ${orderNumber} FOR UPDATE`;
    const current = await tx.order.findUnique(orderQuery);
    if (!current || !samePendingPayment(current)) return false;
    if (current.payment?.providerPreferenceId && current.payment.providerPreferenceId !== preferenceId) return false;
    await tx.payment.update({
      where: { orderId: current.id },
      data: {
        provider: "MERCADO_PAGO",
        providerExternalReference: orderNumber,
        providerPayload: toJsonValue(payload),
        syncError: preferenceError,
        ...(!preferenceError ? {
          providerPreferenceId: preferenceId,
          providerInitPoint: cleanText(payload.init_point) || null,
          providerSandboxInitPoint: cleanText(payload.sandbox_init_point) || null,
          providerStatus: "preference_created",
          providerStatusDetail: null
        } : {})
      }
    });
    // Only the transaction that first saved this preference can open it without a recovery lookup.
    return {
      firstHandoff: !current.payment?.providerPreferenceId && !current.payment?.providerPaymentId &&
        current.payment?.continuationVersion === 0 && current.payment.status === "PENDING" &&
        Boolean(mercadoPagoCheckoutUrl(redirectTo, config.mode))
    };
  });
  if (!saved || !samePendingPayment(await prisma.order.findUnique(orderQuery))) return orderResult;
  if (preferenceError) throw new MercadoPagoError(preferenceError);

  return {
    orderNumber,
    redirectTo,
    provider: "MERCADO_PAGO",
    external: true,
    firstHandoff: saved.firstHandoff
  };
}

function signatureParts(header: string | null) {
  const parts = new Map<string, string>();
  for (const part of String(header || "").split(",")) {
    const [key, value] = part.split("=");
    if (key && value) parts.set(key.trim(), value.trim());
  }
  return {
    timestamp: parts.get("ts") || "",
    hash: parts.get("v1") || ""
  };
}

function dataIdFrom(url: URL, payload: MercadoPagoWebhookPayload) {
  return cleanText(url.searchParams.get("data.id")) || cleanText(payload.data?.id);
}

function webhookDedupeKey(input: {
  providerEventId: string;
  requestId: string;
  dataId: string;
  eventType: string;
  action: string;
  payload: unknown;
}) {
  const naturalKey = input.providerEventId || [input.requestId, input.dataId, input.eventType, input.action].filter(Boolean).join(":");
  if (naturalKey) return `mercado_pago:${naturalKey}`;
  return `mercado_pago:payload:${createHash("sha256").update(JSON.stringify(input.payload ?? {})).digest("hex")}`;
}

function verifyWebhookSignature(request: Request, url: URL, payload: MercadoPagoWebhookPayload) {
  const secret = cleanText(process.env.MERCADO_PAGO_WEBHOOK_SECRET);
  if (!secret) return { valid: false, reason: "WEBHOOK_SECRET_MISSING" };

  const requestId = cleanText(request.headers.get("x-request-id"));
  const { timestamp, hash } = signatureParts(request.headers.get("x-signature"));
  const dataId = dataIdFrom(url, payload).toLowerCase();

  if (!requestId || !timestamp || !hash || !dataId) {
    return { valid: false, reason: "SIGNATURE_HEADERS_MISSING" };
  }

  const queryId = url.searchParams.get("data.id");
  if (!/^\d+$/.test(timestamp) || !/^[a-fA-F0-9]{64}$/.test(hash) ||
      url.searchParams.getAll("data.id").length > 1 || url.searchParams.getAll("type").length > 1 ||
      (queryId != null && payload.data?.id != null && queryId !== String(payload.data.id)) ||
      (url.searchParams.has("type") && payload.type != null && url.searchParams.get("type") !== payload.type)) {
    return { valid: false, reason: "SIGNATURE_MISMATCH" };
  }
  const manifest = `id:${dataId};request-id:${requestId};ts:${timestamp};`;
  const expected = createHmac("sha256", secret).update(manifest).digest("hex");
  const expectedBuffer = Buffer.from(expected, "hex");
  const receivedBuffer = Buffer.from(hash, "hex");
  if (expectedBuffer.length !== receivedBuffer.length) {
    return { valid: false, reason: "SIGNATURE_MISMATCH" };
  }

  const valid = timingSafeEqual(expectedBuffer, receivedBuffer);
  return {
    valid,
    reason: valid ? "OK" : "SIGNATURE_MISMATCH"
  };
}

function isMercadoPagoSimulatorNotification(input: {
  payload: MercadoPagoWebhookPayload;
  dataId: string;
  eventType: string;
  action: string;
}) {
  return (
    input.payload.live_mode === false &&
    cleanText(input.payload.id) === "123456" &&
    input.dataId === "123456" &&
    input.eventType === "payment" &&
    input.action === "payment.updated"
  );
}

async function fetchPaymentDetails(paymentId: string, accessToken: string) {
  const response = await fetch(`${MERCADO_PAGO_API_BASE}/v1/payments/${encodeURIComponent(paymentId)}`, {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
    headers: {
      Authorization: `Bearer ${accessToken}`
    }
  });
  const payload = (await response.json().catch(() => ({}))) as MercadoPagoPaymentResponse & Record<string, unknown>;
  if (!response.ok) {
    throw new MercadoPagoError(cleanText(payload.message) || "Não foi possível consultar o pagamento Mercado Pago.");
  }
  return payload;
}

// Legacy receipts may omit metadata. An explicit second order number must
// agree with the reference on every path, including late signed webhooks.
function matchesOrderMetadata(metadata: unknown, orderNumber: string) {
  return metadata == null || (typeof metadata === "object" && !Array.isArray(metadata) &&
    (!("order_number" in metadata) || metadata.order_number === orderNumber));
}

export async function reconcileMercadoPagoPaymentForOrder(
  orderNumber: string, paymentId: string, totalCents: number, options?: { approvedOnly: true }
) {
  const { accessToken, mode } = mercadoPagoConfig();
  const details = await fetchPaymentDetails(paymentId, accessToken);
  if (details?.operation_type === "card_validation" || !matchesOrderMetadata(details?.metadata, orderNumber)) return "review";
  const evidence = verifyMercadoPagoPaymentEvidence(details, { orderNumber, paymentId, totalCents, mode });
  if (options?.approvedOnly) {
    // Only authoritative detail data may settle a missed callback. In particular
    // never let a stale search projection change a hold, failure or adjustment.
    if (evidence !== "approved" || !details.date_approved ||
        details.status_detail !== "accredited" || details.transaction_amount_refunded !== 0 ||
        (details.notification_url != null && details.notification_url !== siteUrl() + "/api/webhooks/mercado-pago")) return "review";
    try {
      await markOrderPaid(orderNumber, {
        source: "mercado_pago", provider: "MERCADO_PAGO", providerPaymentId: paymentId,
        providerExternalReference: orderNumber, providerStatus: "approved",
        providerStatusDetail: cleanText(details.status_detail) || null, providerPayload: toJsonValue(details),
        paidAt: new Date(details.date_approved), verifiedTotalCents: totalCents, approvedOnly: true
      });
      return "paid";
    } catch (error) {
      if (error instanceof OrderError) return "review";
      throw error;
    }
  }
  if (evidence === "review") {
    if (details?.external_reference === orderNumber) {
      const order = await prisma.order.findUnique({ where: { orderNumber }, include: { payment: true } });
      if (order) await recordPaymentReviewIssues(order, details, { paymentId, mode }, "verification_review");
    }
    return evidence;
  }
  const settled = await applyPaymentDetails(details, { paymentId, mode }, "verification");
  if (evidence === "approved") return settled.status === "PAID" ? "paid" : "review";
  return settled.status === String(details.status).toUpperCase() ? evidence : "review";
}

async function applyPaymentDetails(
  paymentDetails: MercadoPagoPaymentResponse & Record<string, unknown>,
  identity: ReviewPaymentIdentity,
  source: "webhook" | "verification" = "webhook"
) {
  const externalReference = cleanText(paymentDetails.external_reference);
  const providerPaymentId = cleanText(paymentDetails.id);
  const providerStatus = cleanText(paymentDetails.status) || "unknown";
  const failed = ["rejected", "cancelled", "canceled"].includes(providerStatus);
  const providerStatusDetail = cleanText(paymentDetails.status_detail) || null;
  const payload = toJsonValue(paymentDetails);

  if (!externalReference) {
    return { status: "MISSING_EXTERNAL_REFERENCE" };
  }

  const order = await prisma.order.findUnique({
    where: { orderNumber: externalReference },
    include: { payment: true, paymentReviewIssues: buyerPaymentAdjustmentSelect.paymentReviewIssues }
  });
  if (!order || !order.payment) {
    return { status: "ORDER_NOT_FOUND", orderNumber: externalReference };
  }
  const hasAdjustment = hasMercadoPagoRefundEvidence(paymentDetails) ||
    ["refunded", "charged_back", "in_mediation"].includes(providerStatus);
  if (!matchesOrderMetadata(paymentDetails.metadata, order.orderNumber) ||
      !isVerifiedPaymentReviewIdentity(order, paymentDetails, identity)) {
    return { status: "PAYMENT_IDENTITY_MISMATCH", orderNumber: externalReference };
  }
  const orderId = order.id;

  const receivedAmountCents = amountToCents(paymentDetails.transaction_amount);
  const providerUpdate = {
    provider: "MERCADO_PAGO" as const,
    providerPaymentId: providerPaymentId || null,
    providerExternalReference: externalReference,
    providerStatus,
    providerStatusDetail,
    providerPayload: payload,
    ...(source === "webhook" ? { lastWebhookAt: new Date() } : {})
  };

  async function recordProviderStatus(syncError: string | null, markFailed = false) {
    const updated = await prisma.payment.updateMany({
      where: {
        orderId,
        status: { not: "PAID" },
        // A delayed failure for an earlier attempt cannot release another payment's hold.
        ...(failed ? { OR: [{ providerPaymentId: null }, { providerPaymentId }] } : {}),
        ...(source === "verification" ? { provider: "MERCADO_PAGO", order: { status: "PENDING_PAYMENT" } } : {})
      },
      data: {
        ...providerUpdate,
        status: markFailed ? "FAILED" : isMercadoPagoProcessingStatus(providerStatus) ? "PENDING" : undefined,
        syncError
      }
    });
    if (source === "webhook" && updated.count === 0 && providerPaymentId) {
      await prisma.payment.updateMany({
        where: { orderId, status: "PAID", provider: "MERCADO_PAGO", providerPaymentId },
        data: { lastWebhookAt: providerUpdate.lastWebhookAt, syncError }
      });
    }
  }

  const legacyAmountHold = order.payment.status === "PAID" &&
    order.payment.syncError?.startsWith("Valor Mercado Pago não confere:") &&
    receivedAmountCents === order.totalCents;
  if (!hasAdjustment && order.payment.providerPaymentId === providerPaymentId &&
      (deriveBuyerPaymentAdjustment(order) || legacyAmountHold)) {
    // Keep historical syncError-only evidence across delayed approved/pending/rejected notices.
    // Still record any independently verifiable mismatch for the admin review queue.
    await recordPaymentReviewIssues(order, paymentDetails, identity);
    return { status: "PAYMENT_REVIEW", orderNumber: externalReference };
  }

  if (receivedAmountCents !== order.totalCents) {
    const message = `Valor Mercado Pago não confere: recebido ${receivedAmountCents ?? "desconhecido"} cents, pedido ${order.totalCents} cents.`;
    await recordPaymentReviewIssues(order, paymentDetails, identity);
    await recordProviderStatus(message);
    return { status: "AMOUNT_MISMATCH", orderNumber: externalReference };
  }

  if (providerStatus === "approved") {
    if (hasMercadoPagoRefundEvidence(paymentDetails) || order.paymentReviewIssues?.some(issue =>
      issue.providerPaymentId === providerPaymentId)) {
      // Partial refunds retain status=approved at the provider. They must not trigger
      // stock/fulfillment settlement or erase previously recorded adjustment evidence.
      await recordPaymentReviewIssues(order, paymentDetails, identity);
      await recordProviderStatus("Pagamento com ocorrência registrada no Mercado Pago; revisão necessária.");
      return { status: "PAYMENT_REVIEW", orderNumber: externalReference };
    }
    const evidence = verifyMercadoPagoPaymentEvidence(paymentDetails, {
      ...identity, orderNumber: order.orderNumber, totalCents: order.totalCents
    });
    if (evidence !== "approved" || !paymentDetails.date_approved) {
      if (isVerifiedPaymentReviewIdentity(order, paymentDetails, identity)) {
        await recordPaymentReviewIssues(order, paymentDetails, identity, "verification_review");
        await recordProviderStatus("A confirmação da captura do pagamento requer revisão.");
      }
      return { status: "PAYMENT_REVIEW", orderNumber: externalReference };
    }
    try {
      const settledOrder = await markOrderPaid(externalReference, {
        ...providerUpdate,
        source: "mercado_pago",
        verifiedTotalCents: receivedAmountCents,
        providerPaymentId,
        providerStatus,
        paidAt: new Date(paymentDetails.date_approved)
      });
      // The locked settlement snapshot holds the winning ID even if two approvals arrived concurrently.
      if (order.payment.provider === "MERCADO_PAGO") await recordPaymentReviewIssues(settledOrder, paymentDetails, identity);
      return { status: "PAID", orderNumber: externalReference };
    } catch (error) {
      if (!(error instanceof OrderError)) throw error;
      const current = await prisma.order.findUnique({ where: { orderNumber: externalReference }, include: { payment: true } });
      if (current) await recordPaymentReviewIssues(current, paymentDetails, identity, "settlement_blocked");
      await recordProviderStatus(error.message);
      return { status: "SETTLEMENT_FAILED", orderNumber: externalReference };
    }
  }

  const manualReviewStatuses = new Set(["refunded", "charged_back"]);
  await recordPaymentReviewIssues(order, paymentDetails, identity);
  await recordProviderStatus(
    failed || manualReviewStatuses.has(providerStatus) ? `Mercado Pago retornou ${providerStatus}.` : null,
    failed
  );

  return { status: providerStatus.toUpperCase(), orderNumber: externalReference };
}

export async function processMercadoPagoWebhook(request: Request, payload: MercadoPagoWebhookPayload) {
  if (isJtDemoDatabase()) return { httpStatus: 403, body: { ok: false, status: "DISABLED" } };
  const url = new URL(request.url);
  const providerEventId = cleanText(payload.id);
  const requestId = cleanText(request.headers.get("x-request-id"));
  const dataId = dataIdFrom(url, payload);
  const eventType = cleanText(payload.type || url.searchParams.get("type") || url.searchParams.get("topic"));
  const action = cleanText(payload.action || url.searchParams.get("action"));
  const dedupeKey = webhookDedupeKey({ providerEventId, requestId, dataId, eventType, action, payload });
  const signature = verifyWebhookSignature(request, url, payload);
  const payloadJson = toJsonValue(payload);

  if (signature.reason === "WEBHOOK_SECRET_MISSING") {
    return {
      httpStatus: 503,
      body: { ok: false, status: signature.reason }
    };
  }

  if (!signature.valid) {
    const legacy = legacyReceipt(url, payload);
    if (legacy) {
      // Acknowledge transport only AFTER persistence. Unverified receipts can
      // neither initiate a provider lookup nor change any order/payment data.
      await prisma.paymentWebhookEvent.upsert({
        where: { dedupeKey: legacy.dedupeKey },
        update: { requestId },
        create: {
          dedupeKey: legacy.dedupeKey, requestId, eventType: legacy.topic,
          action: "ipn.received", signatureValid: false, payload: payloadJson
        }
      });
      return { httpStatus: 200, body: { ok: true, status: "IPN_RECEIVED" } };
    }
    const rejectedKey = rejectedNoticePrefix + createHash("sha256").update(dedupeKey).digest("hex");
    await prisma.paymentWebhookEvent.upsert({
      where: { dedupeKey: rejectedKey },
      update: { requestId, payload: payloadJson },
      create: {
        dedupeKey: rejectedKey, providerEventId, requestId, dataId, eventType, action,
        signatureValid: false, payload: payloadJson
      }
    });
    console.warn("mp.webhook.rejected", signature.reason);
    return { httpStatus: 401, body: { ok: false, status: signature.reason } };
  }

  // A non-payment notification must never be looked up as a payment with a
  // coincidentally equal number. Keep unhandled signed events visible to ops.
  if (eventType !== "payment" || !/^[1-9]\d{0,29}$/.test(dataId)) {
    console.warn("mp.webhook.unsupported");
    return { httpStatus: 422, body: { ok: false, status: "UNSUPPORTED_EVENT" } };
  }

  const existing = await prisma.paymentWebhookEvent.findUnique({ where: { dedupeKey } });
  if (existing?.signatureValid && existing.dataId !== dataId) {
    console.warn("mp.webhook.conflicting_id");
    return { httpStatus: 409, body: { ok: false, status: "EVENT_CONFLICT" } };
  }
  if (existing?.processedAt && existing.signatureValid) {
    return { httpStatus: 200, body: { ok: true, status: "DUPLICATE", dataId } };
  }

  const fields = { providerEventId, requestId, dataId, eventType, action, signatureValid: true, payload: payloadJson };
  if (existing && !existing.signatureValid) {
    // Reclaim a historical rejection atomically. Never clear a concurrent
    // success or inherit the old rejection's misleading processedAt timestamp.
    await prisma.paymentWebhookEvent.updateMany({
      where: { dedupeKey, signatureValid: false }, data: { ...fields, processedAt: null }
    });
  }
  const event = await prisma.paymentWebhookEvent.upsert({
    where: { dedupeKey },
    update: { requestId },
    create: { dedupeKey, ...fields }
  });
  if (event.signatureValid === false || (event.dataId != null && event.dataId !== dataId)) {
    console.warn("mp.webhook.conflicting_id");
    return { httpStatus: 409, body: { ok: false, status: "EVENT_CONFLICT" } };
  }
  if (event.processedAt) return { httpStatus: 200, body: { ok: true, status: "DUPLICATE", dataId } };

  if (isMercadoPagoSimulatorNotification({ payload, dataId, eventType, action })) {
    await prisma.paymentWebhookEvent.update({
      where: { id: event.id },
      data: { processedAt: new Date() }
    });
    return { httpStatus: 200, body: { ok: true, status: "SIMULATOR_RECEIVED", dataId } };
  }

  const config = mercadoPagoConfig();
  const { accessToken, mode } = config;
  let paymentDetails: Awaited<ReturnType<typeof fetchPaymentDetails>>;
  try {
    paymentDetails = await fetchPaymentDetails(dataId, accessToken);
  } catch (error) {
    await reportNotice(dataId, "PROVIDER_ERROR", error instanceof MercadoPagoError ? "HTTP_ERROR" : "NETWORK_ERROR");
    throw new ReportedNoticeError("Consulta de pagamento indisponível.");
  }
  if (paymentDetails?.operation_type === "card_validation") {
    if (!await unlinkedCardValidation(paymentDetails, dataId, mode)) {
      await reportNotice(dataId, "UNRESOLVED", "CARD_VALIDATION_CONFLICT");
      return { httpStatus: 502, body: { ok: false, status: "PAYMENT_REVIEW" } };
    }
    await recordNoticeCheck(dataId, "CARD_VALIDATION", "ZERO_DOLLAR_AUTH");
    await prisma.paymentWebhookEvent.update({ where: { id: event.id }, data: { processedAt: new Date() } });
    return { httpStatus: 200, body: { ok: true, status: "CARD_VALIDATION" } };
  }
  const missing = missingPaymentField(paymentDetails);
  if (missing) {
    if (missing === "MISSING_REFERENCE" && await externalReceipt(paymentDetails, dataId, config).catch(() => false)) {
      // Acknowledge transport only after persisting the external classification.
      // Never reach order mutation or mark any payment as successful here.
      await recordNoticeCheck(dataId, "EXTERNAL", "OTHER_COLLECTOR");
      await prisma.paymentWebhookEvent.update({ where: { id: event.id }, data: { processedAt: new Date() } });
      return { httpStatus: 200, body: { ok: true, status: "EXTERNAL_RECEIPT" } };
    }
    await reportNotice(dataId, "INCOMPLETE", missing);
    throw new ReportedNoticeError("Resposta de pagamento incompleta.");
  }
  const result = await applyPaymentDetails(paymentDetails, { paymentId: dataId, mode });
  if (["MISSING_EXTERNAL_REFERENCE", "ORDER_NOT_FOUND", "PAYMENT_IDENTITY_MISMATCH"].includes(result.status)) {
    await reportNotice(dataId, "UNRESOLVED", result.status);
    return { httpStatus: 502, body: { ok: false, status: result.status } };
  }
  if (["AMOUNT_MISMATCH", "SETTLEMENT_FAILED", "PAYMENT_REVIEW", "REFUNDED", "IN_MEDIATION", "CHARGED_BACK"].includes(result.status)) {
    await reportNotice(dataId, "REVIEW", result.status);
  } else {
    await noteRecovery(dataId, "VALID_CALLBACK");
  }

  await prisma.paymentWebhookEvent.update({
    where: { id: event.id },
    data: { processedAt: new Date() }
  });

  return {
    httpStatus: 200,
    body: {
      ok: true,
      status: result.status,
      dataId,
      orderNumber: "orderNumber" in result ? result.orderNumber : undefined
    }
  };
}
