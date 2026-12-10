import { prisma } from "@/lib/db";
import { sameOriginRequest } from "@/lib/order-access-core";
import { isShoppingStage } from "@/lib/shopping-stages";
import { analyticsHashSecret } from "@/lib/site-analytics";
import { brazilDateKey, eventDateFromKey, hmacAnalyticsValue, isAnalyticsBot, normalizeAnalyticsIdentifier } from "@/lib/site-analytics-core";

export async function POST(request: Request) {
  const headers = request.headers;
  if (!sameOriginRequest(request.url, headers.get("origin"))) return new Response(null, { status: 403 });
  if (headers.get("dnt") === "1" || headers.get("sec-gpc") === "1" || isAnalyticsBot(headers.get("user-agent") || "")) {
    return new Response(null, { status: 204 });
  }
  const body = await request.json().catch(() => null);
  const stages: unknown = body?.stages;
  const sessionId = typeof body?.sessionId === "string" && normalizeAnalyticsIdentifier(body.sessionId);
  if (!sessionId || !Array.isArray(stages) || stages.length < 1 || stages.length > 2 || !stages.every(isShoppingStage)) {
    return new Response(null, { status: 400 });
  }
  const eventDate = eventDateFromKey(brazilDateKey());
  const sessionHash = hmacAnalyticsValue(analyticsHashSecret(), sessionId);
  await prisma.shoppingStageDay.createMany({
    data: stages.map((stage) => ({ eventDate, stage, sessionHash })),
    skipDuplicates: true
  });
  return new Response(null, { status: 204 });
}
