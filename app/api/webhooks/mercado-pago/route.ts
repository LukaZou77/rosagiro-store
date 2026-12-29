import { after, NextResponse } from "next/server";
import { MercadoPagoError, processMercadoPagoWebhook, ReportedNoticeError } from "@/lib/mercado-pago";
import { syncMercadoPagoRefunds } from "@/lib/mercado-pago-refund-sync";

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
    // Only a verified, persisted adjustment can schedule this read. Never
    // extend the customer's checkout or change the original acknowledgement.
    if (result.httpStatus === 200 && "dataId" in result.body && typeof result.body.dataId === "string" &&
        ["PAYMENT_REVIEW", "REFUNDED", "CHARGED_BACK", "IN_MEDIATION"].includes(result.body.status)) {
      const id = result.body.dataId;
      try {
        after(() => syncMercadoPagoRefunds(id).catch(() => console.error("mp.refunds.deferred")));
      } catch {
        // The durable review row will be picked up by the authenticated cron.
        console.warn("mp.refunds.deferred");
      }
    }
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
