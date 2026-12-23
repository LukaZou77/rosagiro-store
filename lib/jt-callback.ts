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

function testConfig(env: Env, now: number) {
  try {
    const data = JSON.parse(env.JT_CALLBACK_SANDBOX || "null");
    if (!Number.isSafeInteger(data?.expires) || data.expires <= now) return null;
    return config(data.account, data.key);
  } catch {
    return null;
  }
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

function validSignature(request: Request, body: string, auth: Account, now: number) {
  const digest = request.headers.get("digest") ?? "";
  const timestamp = request.headers.get("timestamp") ?? "";
  if (request.headers.get("apiAccount") !== auth.account ||
      !/^\d{13}$/.test(timestamp) || Math.abs(Number(timestamp) - now) > MAX_SKEW ||
      !/^[A-Za-z0-9+/]{22}==$/.test(digest)) return false;
  // J&T signs the decoded form field exactly as transmitted, before JSON parsing.
  const expected = createHash("md5").update(body, "utf8").update(auth.key, "utf8").digest("base64");
  return timingSafeEqual(Buffer.from(expected, "ascii"), Buffer.from(digest, "ascii"));
}

function rowFor(kind: JtKind, accountRef: string, event: JtEvent): JtRow {
  const { billCode, orderId: orderRef, occurredAt, fields } = event;
  // The header timestamp can change on retry. Key each scan independently of batch order.
  const eventKey = sha256(JSON.stringify([accountRef, kind, billCode, orderRef, occurredAt,
    Object.keys(fields).sort().map(key => [key, fields[key]])]));
  return { eventKey, accountRef, kind, billCode, orderRef, fields,
    occurredAt: occurredAt === null ? null : new Date(occurredAt) };
}

export async function receiveJtCallback(
  request: Request, kind: JtKind, save: Save, env: Env = process.env, now = Date.now()
) {
  const search = new URL(request.url).search;
  const sandbox = search === "?sandbox=1";
  function failure(status: number, reason: string) {
    // No raw form, account, signatures, customer details or exception data in logs.
    if (sandbox) console.warn("jt.sandbox", kind, reason);
    return Response.json({ code: "0", msg: "rejected", data: null }, { status, headers });
  }
  if (request.method !== "POST") return failure(405, "method");
  if (search && !sandbox) return failure(400, "query");
  const type = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (type !== "application/x-www-form-urlencoded") return failure(415, "format");
  if (!request.headers.get("digest") || !request.headers.get("apiAccount") ||
      !request.headers.get("timestamp")) return failure(401, "headers");
  const production = config(env.JT_CALLBACK_ACCOUNT, env.JT_CALLBACK_PRIVATE_KEY);
  const auth = sandbox ? testConfig(env, now) : production;
  if (!auth || (sandbox && (auth.account === production?.account || auth.key === production?.key)))
    return failure(503, "unconfigured");
  let events: JtEvent[];
  try {
    const body = await readForm(request);
    if (!body) return failure(400, "body");
    if (!validSignature(request, body, auth, now)) return failure(401, "signature");
    events = parseJtPayload(kind, JSON.parse(body));
  } catch {
    return failure(400, "payload");
  }
  if (sandbox) {
    // Public J&T example credentials are never authority to write a real event.
    console.info("jt.sandbox", kind, "validated");
  } else {
    try {
      const scope = sha256("jt-br:live:" + auth.account);
      await save(events.map(e => rowFor(kind, scope, e)));
    } catch {
      return failure(503, "storage");
    }
  }
  return Response.json({ code: "1", msg: "success", data: "SUCCESS" }, { headers });
}

export function jtPost(kind: JtKind) {
  return (request: Request) => receiveJtCallback(request, kind, async rows => {
    const { prisma } = await import("@/lib/db");
    await prisma.jtCallbackEvent.createMany({ data: rows, skipDuplicates: true });
  });
}
