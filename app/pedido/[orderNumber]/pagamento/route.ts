import { NextResponse } from "next/server";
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
      payment: {
        select: {
          status: true,
          paidAt: true,
          provider: true,
          providerStatus: true,
          providerPaymentId: true,
          providerPreferenceId: true,
          providerInitPoint: true,
          providerSandboxInitPoint: true
        }
      }
    }
  });
}

export async function HEAD(request: Request, { params }: RouteContext) {
  const { orderNumber } = await params;
  if (!(await hasOrderRequestAccess(request, orderNumber))) {
    return new NextResponse(null, { status: 403, headers });
  }

  const order = await findOrderPayment(orderNumber);
  if (!order) return new NextResponse(null, { status: 404, headers });

  const payment = order.payment;
  const hold = mercadoPagoPaymentHold(payment);
  let status = "REVIEW";
  if (order.status === "CANCELED") status = "CANCELED";
  else if (isPaymentConfirmed(payment?.status, payment?.paidAt, payment?.providerStatus)) status = "PAID";
  else if (payment?.providerStatus === simulatedPaymentConfirmedStatus) status = "TEST_CONFIRMED";
  else if (hold === "processing") status = "PROCESSING";
  else if (!hold && savedMercadoPagoCheckoutUrl(order, paymentModeForEnvironment())) status = "MERCADO_PAGO";
  else if (!hold && order.status === "PENDING_PAYMENT" && payment && payment.status !== "PAID" && !payment.paidAt) status = "PENDING";

  return new NextResponse(null, {
    headers: {
      ...headers,
      [checkoutPaymentStatusHeader]: status,
      ...(payment?.provider === "MERCADO_PAGO" ? { [checkoutPaymentProviderHeader]: payment.provider } : {})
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
  const checkoutUrl = order && savedMercadoPagoCheckoutUrl(order, paymentModeForEnvironment());
  const response = NextResponse.redirect(checkoutUrl || trackingUrl, { headers });
  return setPaymentContinuationCookie(response, orderNumber, false);
}
