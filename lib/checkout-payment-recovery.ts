import "server-only";

import { buyerPaymentAdjustmentSelect, deriveBuyerPaymentAdjustment } from "@/lib/buyer-payment-adjustment";
import { prisma } from "@/lib/db";
import { freightTotalSelect, hasConsistentFreightTotal } from "@/lib/freight-policy";
import { mercadoPagoConfig, reconcileMercadoPagoPaymentForOrder } from "@/lib/mercado-pago";
import { mercadoPagoPaymentAwaiting, mercadoPagoPaymentHold, savedMercadoPagoCheckoutUrl } from "@/lib/mercado-pago-checkout-url";
import { lookupMercadoPagoCheckout } from "@/lib/mercado-pago-recovery-lookup";
import { isPaymentConfirmed } from "@/lib/payments";

// Preference search is limited by Mercado Pago to the last 90 days. A missing
// record is never sufficient reason to open a new external preference.
const MAX_RECOVERY_AGE_MS = 90 * 24 * 60 * 60_000;

type CheckoutPaymentRecoveryState = "paid" | "processing" | "review" | "canceled" | "expired";
type VerifiedContinuation = { continuationVersion: number };

const orderPaymentSelect = {
  id: true,
  status: true,
  createdAt: true,
  ...freightTotalSelect,
  payment: {
    select: {
      ...buyerPaymentAdjustmentSelect.payment.select,
      amountCents: true,
      status: true,
      paidAt: true,
      continuationVersion: true,
      providerPreferenceId: true,
      providerInitPoint: true,
      providerSandboxInitPoint: true
    }
  },
  paymentReviewIssues: buyerPaymentAdjustmentSelect.paymentReviewIssues
} as const;

function findOrder(orderNumber: string) {
  return prisma.order.findUnique({ where: { orderNumber }, select: orderPaymentSelect });
}

type OrderWithPayment = NonNullable<Awaited<ReturnType<typeof findOrder>>>;

function finalPaymentState(order: OrderWithPayment | null): CheckoutPaymentRecoveryState | null {
  if (!order) return "review";
  if (order.status === "CANCELED") return "canceled";
  if (deriveBuyerPaymentAdjustment(order)) return "review";
  const payment = order.payment;
  if (isPaymentConfirmed(payment?.status, payment?.paidAt, payment?.providerStatus)) return "paid";
  if (!hasConsistentFreightTotal(order)) return "review";
  return null;
}

export async function reconcileCheckoutPayment(orderNumber: string): Promise<CheckoutPaymentRecoveryState | VerifiedContinuation> {
  const order = await findOrder(orderNumber);
  const final = finalPaymentState(order);
  if (final) return final;
  if (!order?.payment || !mercadoPagoPaymentAwaiting(order)) return "review";
  if (Date.now() - order.createdAt.getTime() >= MAX_RECOVERY_AGE_MS) return "review";

  const { payment } = order;
  const verifiedVersion = payment.continuationVersion;
  const config = mercadoPagoConfig();
  const lookup = await lookupMercadoPagoCheckout({
    orderNumber,
    totalCents: order.totalCents,
    existingPreferenceId: payment.providerPreferenceId,
    accessToken: config.accessToken,
    mode: config.mode,
    publicSiteOrigin: config.publicUrl
  });
  if (lookup.kind === "in_review") return finalPaymentState(await findOrder(orderNumber)) ?? "review";

  if (lookup.kind === "paid" || lookup.kind === "processing") {
    const state = await reconcileMercadoPagoPaymentForOrder(orderNumber, lookup.paymentId, order.totalCents);
    const currentOrder = await findOrder(orderNumber);
    return finalPaymentState(currentOrder) ??
      (state === "processing" && mercadoPagoPaymentHold(currentOrder?.payment ?? null) === "processing" ? "processing" : "review");
  }

  if (mercadoPagoPaymentHold(payment) && payment.providerPaymentId) {
    // A previous in-progress or disputed payment cannot be dismissed from an
    // empty search result. Resolve that exact payment before using a link.
    const state = await reconcileMercadoPagoPaymentForOrder(orderNumber, payment.providerPaymentId, order.totalCents);
    const currentOrder = await findOrder(orderNumber);
    const currentFinal = finalPaymentState(currentOrder);
    if (currentFinal) return currentFinal;
    if (state !== "failed") {
      return state === "processing" && mercadoPagoPaymentHold(currentOrder?.payment ?? null) === "processing"
        ? "processing"
        : "review";
    }
  }

  if (lookup.kind !== "preference") return finalPaymentState(await findOrder(orderNumber)) ?? "review";

  const saved = await prisma.$transaction(async (transaction) => {
    // Initialization and settlement follow the same order lock.
    await transaction.$queryRaw`SELECT id FROM "Order" WHERE "orderNumber" = ${orderNumber} FOR UPDATE`;
    const current = await transaction.order.findUnique({ where: { orderNumber }, select: orderPaymentSelect });
    const reconciled = finalPaymentState(current);
    if (reconciled) return reconciled;
    if (
      !current?.payment ||
      current.totalCents !== order.totalCents ||
      !mercadoPagoPaymentAwaiting(current) ||
      mercadoPagoPaymentHold(current.payment) ||
      (current.payment.providerPreferenceId && current.payment.providerPreferenceId !== lookup.id)
    ) {
      return "review";
    }

    // Another tab may have opened the hosted checkout while the provider lookup was running.
    if (current.payment.continuationVersion !== verifiedVersion) return "expired";
    const restoredPayment = {
      ...current.payment,
      providerPreferenceId: lookup.id,
      providerInitPoint: lookup.initPoint,
      providerSandboxInitPoint: lookup.sandboxInitPoint
    };
    if (!savedMercadoPagoCheckoutUrl({ status: current.status, payment: restoredPayment }, config.mode)) return "review";
    await transaction.payment.update({
      where: { orderId: current.id },
      data: {
        providerExternalReference: orderNumber,
        providerPreferenceId: lookup.id,
        providerInitPoint: lookup.initPoint,
        providerSandboxInitPoint: lookup.sandboxInitPoint,
        // Keep provider evidence for a known payment, even after a preference is restored.
        ...(!current.payment.providerPaymentId ? { providerStatus: "preference_reconciled", syncError: null } : {})
      }
    });
    return { continuationVersion: verifiedVersion };
  });
  return saved;
}
