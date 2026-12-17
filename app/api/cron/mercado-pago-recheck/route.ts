import { timingSafeEqual } from "node:crypto";
import { runMercadoPagoRecheck } from "@/lib/mercado-pago-recheck";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 90;

function respond(body: Record<string, unknown>, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const expected = Buffer.from("Bearer " + secret);
  const supplied = Buffer.from(request.headers.get("authorization") ?? "");
  if (!secret?.trim() || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return respond({ ok: false }, 401);
  }
  try {
    const result = await runMercadoPagoRecheck();
    const ok = result.errors === 0;
    if (!ok || result.limited || result.review) console.warn("mp.recheck.attention", result);
    else if (result.paid) console.info("mp.recheck.recovered", result.paid);
    return respond({ ok, ...result }, ok ? 200 : 503);
  } catch {
    console.error("mp.recheck.unavailable");
    return respond({ ok: false }, 503);
  }
}
