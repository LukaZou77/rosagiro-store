import { NextResponse } from "next/server";
import { MercadoPagoError, processMercadoPagoWebhook, ReportedNoticeError } from "@/lib/mercado-pago";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let payload: unknown = {};
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ ok: false, status: "INVALID_JSON" }, { status: 400 });
  }

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ ok: false, status: "INVALID_PAYLOAD" }, { status: 400 });
  }
  try {
    const result = await processMercadoPagoWebhook(request, payload);
    return NextResponse.json(result.body, { status: result.httpStatus });
  } catch (error) {
    if (error instanceof MercadoPagoError) {
      if (!(error instanceof ReportedNoticeError)) console.warn("mp.webhook.configuration", error.status);
      return NextResponse.json({ ok: false, status: "MERCADO_PAGO_ERROR" }, { status: error.status });
    }
    console.error("mp.webhook.processing_failed");
    return NextResponse.json({ ok: false, status: "WEBHOOK_ERROR" }, { status: 500 });
  }
}
