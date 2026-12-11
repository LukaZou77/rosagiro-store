import { NextRequest, NextResponse } from "next/server";
import { normalizeBrazilWhatsapp } from "@/lib/customer-session";
import { setOrderAccessCookie } from "@/lib/order-access";
import { sameOriginRequest } from "@/lib/order-access-core";
import { RECOVERY_API, RECOVERY_COOKIE, RECOVERY_SECONDS, recoveryOrderNumber } from "@/lib/order-recovery-core";
import {
  allowRecoveryStart,
  canOpenRecoveredOrder,
  consultOrderRecovery,
  orderRecoverySecret,
  startOrderRecovery
} from "@/lib/order-recovery";
import { requestClientIp } from "@/lib/request-client-ip";

export const runtime = "nodejs";

const responseHeaders = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow, noarchive"
};

function reply(data: object, status = 200) {
  return NextResponse.json(data, { status, headers: responseHeaders });
}

function badRequest() {
  return reply({ error: "Não foi possível ler a solicitação." }, 400);
}

function openRecoveredOrder(orderNumber: string) {
  return setOrderAccessCookie(reply({ orderHref: "/pedido/" + encodeURIComponent(orderNumber) }), orderNumber);
}

export async function POST(request: NextRequest) {
  if (!sameOriginRequest(request.url, request.headers.get("origin"))) {
    return reply({ error: "Abra a página de acompanhamento da RosaGiro para continuar." }, 403);
  }
  const secret = orderRecoverySecret();
  if (!secret) {
    return reply({ error: "O acompanhamento automático está indisponível. Fale com o atendimento." }, 503);
  }

  let payload: Record<string, unknown>;
  try {
    if (Number(request.headers.get("content-length") || "0") > 2048) return badRequest();
    const body = await request.text();
    if (body.length > 2048) return badRequest();
    const parsed: unknown = JSON.parse(body);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return badRequest();
    payload = parsed as Record<string, unknown>;
  } catch {
    return badRequest();
  }

  const token = request.cookies.get(RECOVERY_COOKIE)?.value;
  try {
    if (payload.action === "iniciar") {
      const whatsapp = typeof payload.whatsapp === "string" && payload.whatsapp.length <= 32
        ? normalizeBrazilWhatsapp(payload.whatsapp)
        : null;
      if (!whatsapp) return reply({ error: "Informe o WhatsApp do pedido com DDD." }, 400);

      if (!(await allowRecoveryStart(requestClientIp(request.headers), secret))) {
        return reply({ error: "Muitas tentativas. Aguarde alguns minutos ou fale com o atendimento." }, 429);
      }
      const recovery = await startOrderRecovery(whatsapp.whatsappDigits, secret, token);
      const response = reply(recovery.state);
      response.cookies.set(RECOVERY_COOKIE, recovery.token, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: RECOVERY_API,
        maxAge: RECOVERY_SECONDS
      });
      return response;
    }

    if (payload.action === "consultar") {
      const cursor = recoveryOrderNumber(payload.cursor);
      const orderNumber = recoveryOrderNumber(payload.orderNumber);
      if ((payload.cursor != null && !cursor) || (payload.orderNumber != null && !orderNumber)) return badRequest();
      const result = await consultOrderRecovery(token, secret, { cursor, orderNumber });
      return "orderNumber" in result ? openRecoveredOrder(result.orderNumber) : reply(result);
    }

    if (payload.action === "abrir") {
      const orderNumber = recoveryOrderNumber(payload.orderNumber);
      if (!orderNumber) return badRequest();
      if (!(await canOpenRecoveredOrder(token, orderNumber))) {
        return reply({ error: "Não foi possível abrir o pedido. Confirme seu WhatsApp novamente." }, 403);
      }
      return openRecoveredOrder(orderNumber);
    }

    return badRequest();
  } catch {
    return reply({ error: "Não foi possível consultar agora. Tente novamente ou fale com o atendimento." }, 503);
  }
}
