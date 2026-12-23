import { createHash, timingSafeEqual } from "node:crypto";
import { parseJtPayload, type JtEvent, type JtKind } from "./jt-callback-payload";

type Env = Record<string, string | undefined>;
type Account = { account: string; key: string };
export type JtRow = {
  eventKey: string;
  accountRef: string;
  kind: JtKind;
  billCode: string | null;
  orderRef: string | null;
  occurredAt: Date | null;
  fields: JtEvent["fields"];
};
type Save = (rows: JtRow[]) => Promise<void>;

const MAX_BYTES = 512 * 1024;
const MAX_SKEW = 5 * 60 * 1000;
const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };
const sha256 = (input: string) => createHash("sha256").update(input, "utf8").digest("hex");

function config(account: unknown, key: unknown): Account | null {
  if (typeof account !== "string" || !/^\d{1,32}$/.test(account) ||
      typeof key !== "string" || key.length < 8 || key.length > 512 ||
      key !== key.trim() || /[\r\n]/.test(key)) return null;
  return { account, key };
}

async function readForm(request: Request): Promise<string | null> {
  if (!request.body || Number(request.headers.get("content-length")) > MAX_BYTES) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let raw = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if ((bytes += value.length) > MAX_BYTES) {
        await reader.cancel();
        return null;
      }
      raw += decoder.decode(value, { stream: true });
    }
    const values = new URLSearchParams(raw + decoder.decode()).getAll("bizContent");
    return values.length === 1 && values[0] ? values[0] : null;
  } finally {
    reader.releaseLock();
  }
}

function signatureIssue(request: Request, body: string, auth: Account, now: number) {
  const digest = request.headers.get("digest") ?? "";
  const timestamp = request.headers.get("timestamp") ?? "";
  const issues: string[] = [];
  if (request.headers.get("apiAccount") !== auth.account) issues.push("account");
  if (!/^\d{13}$/.test(timestamp)) issues.push("timeformat");
  else if (Math.abs(Number(timestamp) - now) > MAX_SKEW) issues.push("clock");
  if (!/^[A-Za-z0-9+/]{22}==$/.test(digest)) {
    issues.push("format");
  } else {
    // J&T signs the decoded form field exactly as transmitted, before JSON parsing.
    const expected = createHash("md5").update(body, "utf8").update(auth.key, "utf8").digest("base64");
    if (!timingSafeEqual(Buffer.from(expected, "ascii"), Buffer.from(digest, "ascii"))) issues.push("signature");
  }
  return issues.join("-");
}

function rowFor(kind: JtKind, accountRef: string, event: JtEvent): JtRow {
  const { billCode, orderId: orderRef, occurredAt, fields } = event;
  // The header timestamp can change on retry. Key each scan independently of batch order.
  const eventKey = sha256(JSON.stringify([accountRef, kind, billCode, orderRef, occurredAt,
    Object.keys(fields).sort().map(key => [key, fields[key]])]));
  return { eventKey, accountRef, kind, billCode, orderRef, fields,
    occurredAt: occurredAt === null ? null : new Date(occurredAt) };
}

// Stable public routing labels for J&T. A label never authorizes storing a notification.
const channels: Record<JtKind, string> = {
  tracking: "acbaf71cf0a65cec5a3b172ffcc06edbd4f31ae095c7fe3c353940c16e5e4c57",
  status: "d610622ea95dbf3685be40994c22dcbcf6f441153cfdbb44b3cd07d9a8fffa4c",
  weight: "8487c0b27bd37e595d88ec5e08181727af7ae6dbbb3598043c4ba36be11268e0",
};
function isChannel(kind: JtKind, search: string) {
  const route = /^\?channel=([a-f0-9]{48})$/.exec(search)?.[1];
  return !!route && sha256("rg-jt-channel:" + kind + ":" + route) === channels[kind];
}

export async function receiveJtCallback(
  request: Request, kind: JtKind, save: Save, env: Env = process.env, now = Date.now()
) {
  const search = new URL(request.url).search;
  function failure(status: number) {
    return Response.json({ code: "0", msg: "rejected", data: null }, { status, headers });
  }
  if (request.method !== "POST") return failure(405);
  if (search && !isChannel(kind, search)) return failure(400);
  const type = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (type !== "application/x-www-form-urlencoded") return failure(415);
  if (!request.headers.get("digest") || !request.headers.get("apiAccount") ||
      !request.headers.get("timestamp")) return failure(401);
  const auth = config(env.JT_CALLBACK_ACCOUNT, env.JT_CALLBACK_PRIVATE_KEY);
  if (!auth) return failure(503);
  let events: JtEvent[];
  try {
    const body = await readForm(request);
    if (!body) return failure(400);
    if (signatureIssue(request, body, auth, now)) return failure(401);
    events = parseJtPayload(kind, JSON.parse(body));
  } catch {
    return failure(400);
  }
  try {
    const scope = sha256("jt-br:live:" + auth.account);
    await save(events.map(e => rowFor(kind, scope, e)));
  } catch {
    return failure(503);
  }
  return Response.json({ code: "1", msg: "success", data: "SUCCESS" }, { headers });
}

export function jtPost(kind: JtKind) {
  return (request: Request) => receiveJtCallback(request, kind, async rows => {
    const { prisma } = await import("@/lib/db");
    await prisma.jtCallbackEvent.createMany({ data: rows, skipDuplicates: true });
  });
}
