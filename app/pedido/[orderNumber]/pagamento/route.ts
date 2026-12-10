import { NextResponse } from "next/server";
import { buyerPaymentAdjustmentSelect, deriveBuyerPaymentAdjustment } from "@/lib/buyer-payment-adjustment";
import { prisma } from "@/lib/db";
import { mercadoPagoPaymentHold, savedMercadoPagoCheckoutUrl } from "@/lib/mercado-pago-checkout-url";
import { hasOrderRequestAccess, hasPaymentContinuation, setPaymentContinuationCookie } from "@/lib/order-access";
import {
  checkoutPaymentProviderHeader,
  checkoutPaymentStatusHeader,
  isPaymentConfirmed,
  paymentModeForEnvironment,
  simulatedPaymentConfirmedStatus
} from "@/lib/payments";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };

type RouteContext = { params: Promise<{ orderNumber: string }> };

function findOrderPayment(orderNumber: string) {
  return prisma.order.findUnique({
    where: { orderNumber },
    select: {
      status: true,
      paymentReviewIssues: buyerPaymentAdjustmentSelect.paymentReviewIssues,
      payment: {
        select: {
          ...buyerPaymentAdjustmentSelect.payment.select,
          status: true,
          paidAt: true,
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
  if (hold === "processing") return "PROCESSING";
  if (!hold && savedMercadoPagoCheckoutUrl(order, paymentModeForEnvironment())) return "MERCADO_PAGO";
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

  return new NextResponse(null, {
    headers: {
      ...headers,
      [checkoutPaymentStatusHeader]: paymentStatusForOrder(order),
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
  if (!hasPaymentContinuation(request, orderNumber)) return NextResponse.redirect(trackingUrl, { headers });

  const order = await findOrderPayment(orderNumber);
  const checkoutUrl = order && !deriveBuyerPaymentAdjustment(order) && savedMercadoPagoCheckoutUrl(order, paymentModeForEnvironment());
  const response = NextResponse.redirect(checkoutUrl || trackingUrl, { headers });
  return setPaymentContinuationCookie(response, orderNumber, false);
}
