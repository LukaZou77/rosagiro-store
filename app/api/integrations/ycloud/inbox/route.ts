import { createHash, timingSafeEqual } from "node:crypto";
import { RG_WHATSAPP_RECIPIENT } from "@/lib/ycloud-account";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_INBOX_ID = 9_223_372_036_854_775_807n;
const RESPONSE_HEADERS = {
  "Cache-Control": "private, no-store",
  Vary: "Authorization",
  "X-Robots-Tag": "noindex, nofollow"
};

function authorized(request: Request, token: string): boolean {
  const authorization = request.headers.get("authorization") ?? "";
  const actual = createHash("sha256").update(authorization).digest();
  const expected = createHash("sha256").update(`Bearer ${token}`).digest();

  return timingSafeEqual(actual, expected);
}

export async function GET(request: Request) {
  const token = process.env.RG_WHATSAPP_READ_TOKEN;
  if (!token || !/^[\x21-\x7e]+$/.test(token)) {
    return Response.json({ ok: false }, { status: 503, headers: RESPONSE_HEADERS });
  }
  if (!authorized(request, token)) {
    return Response.json(
      { ok: false },
      { status: 401, headers: { ...RESPONSE_HEADERS, "WWW-Authenticate": "Bearer" } }
    );
  }

  const search = new URL(request.url).searchParams;
  const after = search.get("after") ?? "0";
  const limit = search.get("limit") ?? "25";
  const includeContent = search.get("includeContent") ?? "false";
  if (
    [...search.keys()].some((key) => !["after", "limit", "includeContent"].includes(key) || search.getAll(key).length > 1) ||
    !/^(0|[1-9][0-9]{0,18})$/.test(after) ||
    BigInt(after) > MAX_INBOX_ID ||
    !/^(?:[1-9][0-9]?|100)$/.test(limit) ||
    !["true", "false"].includes(includeContent)
  ) {
    return Response.json({ ok: false }, { status: 400, headers: RESPONSE_HEADERS });
  }

  const batchSize = Number(limit);
  try {
    const { prisma } = await import("@/lib/db");
    const rows = await prisma.yCloudInboundMessage.findMany({
      where: { recipient: RG_WHATSAPP_RECIPIENT, id: { gt: BigInt(after) } },
      orderBy: { id: "asc" },
      take: batchSize + 1,
      select: {
        id: true,
        sender: true,
        recipient: true,
        messageType: true,
        receivedAt: true,
        message: includeContent === "true"
      }
    });
    const messages = rows.slice(0, batchSize).map((row) => ({ ...row, id: row.id.toString() }));

    return Response.json(
      { ok: true, messages, nextCursor: messages.at(-1)?.id ?? after, hasMore: rows.length > batchSize },
      { headers: RESPONSE_HEADERS }
    );
  } catch {
    return Response.json({ ok: false }, { status: 503, headers: RESPONSE_HEADERS });
  }
}
