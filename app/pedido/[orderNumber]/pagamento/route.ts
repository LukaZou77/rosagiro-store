import { NextResponse } from "next/server";
import { buyerPaymentAdjustmentSelect, deriveBuyerPaymentAdjustment } from "@/lib/buyer-payment-adjustment";
import { prisma } from "@/lib/db";
import { freightTotalSelect, hasConsistentFreightTotal } from "@/lib/freight-policy";
import { isJtDemoDatabase } from "@/lib/jt-freight";
import { mercadoPagoPaymentHold, savedMercadoPagoCheckoutUrl } from "@/lib/mercado-pago-checkout-url";
import { getPaymentContinuationVersion, hasOrderRequestAccess, setPaymentContinuationCookie } from "@/lib/order-access";
import type { Prisma } from "@/src/generated/prisma/client";
import {
  checkoutPaymentActionHeader,
  checkoutPaymentProviderHeader,
  checkoutPaymentStatusHeader,
  isPaymentConfirmed,
  isPendingAssistedTransfer,
  paymentModeForEnvironment,
  simulatedPaymentConfirmedStatus
} from "@/lib/payments";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };

type RouteContext = { params: Promise<{ orderNumber: string }> };

function findOrderPayment(orderNumber: string, db: Pick<Prisma.TransactionClient, "order"> = prisma) {
  return db.order.findUnique({
    where: { orderNumber },
    select: {
      id: true,
      status: true,
      ...freightTotalSelect,
      paymentReviewIssues: buyerPaymentAdjustmentSelect.paymentReviewIssues,
      payment: {
        select: {
          ...buyerPaymentAdjustmentSelect.payment.select,
          amountCents: true,
          method: true,
          status: true,
          paidAt: true,
          continuationVersion: true,
          providerPreferenceId: true,
          providerInitPoint: true,
          providerSandboxInitPoint: true
        }
      }
    }
  });
}

function paymentStatusForOrder(order: NonNullable<Awaited<ReturnType<typeof findOrderPayment>>>) {
  if (order.status === "CANCELED") return "CANCELED";
  if (deriveBuyerPaymentAdjustment(order)) return "REVIEW";

  const payment = order.payment;
  const hold = mercadoPagoPaymentHold(payment);
  if (isPaymentConfirmed(payment?.status, payment?.paidAt, payment?.providerStatus)) return "PAID";
  if (payment?.providerStatus === simulatedPaymentConfirmedStatus) return "TEST_CONFIRMED";
  if (!hasConsistentFreightTotal(order)) return "REVIEW";
  if (hold === "processing") return "PROCESSING";
  if (!isJtDemoDatabase() && !hold && savedMercadoPagoCheckoutUrl(order, paymentModeForEnvironment())) return "MERCADO_PAGO";
  if (!hold && order.status === "PENDING_PAYMENT" && payment && payment.status !== "PAID" && !payment.paidAt) return "PENDING";
  return "REVIEW";
}

export async function HEAD(request: Request, { params }: RouteContext) {
  const { orderNumber } = await params;
  if (!(await hasOrderRequestAccess(request, orderNumber))) {
    return new NextResponse(null, { status: 403, headers });
  }

  const order = await findOrderPayment(orderNumber);
  if (!order) return new NextResponse(null, { status: 404, headers });

  const status = paymentStatusForOrder(order);
  return new NextResponse(null, {
    headers: {
      ...headers,
      [checkoutPaymentStatusHeader]: status,
      ...(status === "PENDING" && isPendingAssistedTransfer(order) ? { [checkoutPaymentActionHeader]: "WHATSAPP" } : {}),
      ...(order.payment?.provider === "MERCADO_PAGO" ? { [checkoutPaymentProviderHeader]: order.payment.provider } : {})
    }
  });
}

export async function GET(request: Request, { params }: RouteContext) {
  const { orderNumber } = await params;
  if (!(await hasOrderRequestAccess(request, orderNumber))) {
    return NextResponse.json({ error: "Acesso ao pedido não autorizado." }, { status: 403, headers });
  }

  const trackingUrl = new URL(`/pedido/${encodeURIComponent(orderNumber)}`, request.url);
  const version = getPaymentContinuationVersion(request, orderNumber);
  if (version === null || isJtDemoDatabase()) return NextResponse.redirect(trackingUrl, { headers });

  const checkoutUrl = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Order" WHERE "orderNumber" = ${orderNumber} FOR UPDATE`;
    const order = await findOrderPayment(orderNumber, tx);
    if (!order?.payment || order.payment.continuationVersion !== version || deriveBuyerPaymentAdjustment(order)) return null;
    if (!hasConsistentFreightTotal(order)) return null;
    const url = savedMercadoPagoCheckoutUrl(order, paymentModeForEnvironment());
    if (!url) return null;
    // All tabs that verified before this handoff share one opportunity to open the hosted checkout.
    const claimed = await tx.payment.updateMany({
      where: {
        orderId: order.id, continuationVersion: version, status: order.payment.status, paidAt: null,
        providerStatus: order.payment.providerStatus, providerPaymentId: order.payment.providerPaymentId
      },
      data: { continuationVersion: { increment: 1 } }
    });
    return claimed.count === 1 ? url : null;
  });
  const response = NextResponse.redirect(checkoutUrl || trackingUrl, { headers });
  return setPaymentContinuationCookie(response, orderNumber, null);
}
