import { NextResponse } from "next/server";
import { reconcileCheckoutPayment } from "@/lib/checkout-payment-recovery";
import { LocalRateLimiter } from "@/lib/local-rate-limit";
import { hasOrderRequestAccess, setPaymentContinuationCookie } from "@/lib/order-access";
import { sameOriginRequest } from "@/lib/order-access-core";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ orderNumber: string }> };
const limiter = new LocalRateLimiter(2000);
const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };

export async function POST(request: Request, { params }: RouteContext) {
  const { orderNumber } = await params;
  if (!sameOriginRequest(request.url, request.headers.get("origin")) || !(await hasOrderRequestAccess(request, orderNumber))) {
    return NextResponse.json({ error: "Abra o pedido autorizado para verificar o pagamento." }, { status: 403, headers });
  }

  const rate = limiter.consume(orderNumber, 5, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Aguarde um pouco antes de verificar novamente." },
      { status: 429, headers: { ...headers, "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  try {
    const result = await reconcileCheckoutPayment(orderNumber);
    const state = typeof result === "string" ? result : "available";
    return setPaymentContinuationCookie(NextResponse.json({ state }, { headers }), orderNumber,
      typeof result === "string" ? null : result.continuationVersion);
  } catch {
    const response = NextResponse.json(
      { error: "Não foi possível verificar o pagamento agora. Aguarde e tente novamente neste pedido." },
      { status: 503, headers }
    );
    return setPaymentContinuationCookie(response, orderNumber, null);
  }
}
