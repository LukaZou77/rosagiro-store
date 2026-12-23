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

// Summarize the *shape* of failed sandbox examples only. No identifiers, unknown
// field names, raw values, hashes or submitted credentials leave the handler.
function sampleShape(body: string, kind: JtKind) {
  try {
    const sample = JSON.parse(body);
    if (Array.isArray(sample)) return "array";
    if (!sample || typeof sample !== "object") return "scalar";
    try {
      parseJtPayload(kind, sample);
      return "valid";
    } catch {
      const keys = ["billCode", "billCodes", "details", "txlogisticId", "jtOrderId", "scanType",
        "time", "height", "length", "width", "packageInsideChargeWeight", "weight", "data"];
      const present = keys.filter(k => Object.hasOwn(sample, k));
      const scan = Array.isArray(sample.details) && sample.details[0];
      if (scan && typeof scan === "object") {
        if (scan.billCode && scan.billCode !== sample.billCode) present.push("differentBill");
        if ("scanTime" in scan) present.push("scanTime");
        if ("scanType" in scan) present.push("eventType");
        if ("scanCode" in scan) present.push("eventCode");
      }
      return present.join("-") || "unknown";
    }
  } catch {
    return "json";
  }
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

function testPacket(kind: JtKind, raw: string) {
  const shape = sampleShape(raw, kind);
  if (kind !== "status" || shape === "valid") return shape;
  try {
    const p = JSON.parse(raw);
    if (!p || typeof p !== "object" || Array.isArray(p)) return shape;
    const field = (k: string) => typeof p[k] === "string" && /^[a-zA-Z0-9_./:-]{1,64}$/.test(p[k]);
    const markers = ["waybillStatus", "waybillStatusCode", "waybillStatusName", "waybillTime",
      "logisticStatus", "logisticsStatus", "logisticTime", "updateTime", "createTime", "orderCreateTime",
      "operateTime", "operationTime", "pushTime", "changeTime", "collectTime", "deliveryTime",
      "scanDate", "scanDateTime", "scanTypeId", "scanTypeName", "state", "type", "statusName",
      "orderState", "orderType", "orderStatusCode", "customerOrderNo", "orderNumber", "orderSn",
      "expressType", "expressNo", "remark", "reason", "reasonCode", "exceptionCode", "weight",
      "cancelReason", "cancelTime", "cancelType", "cancelReasonCode", "cancelStatus", "cancelDate",
      "requestTime", "createDate", "lastUpdateTime", "scanCode", "waybillCode", "orderSource"];
    const recognized = markers.filter(k => Object.hasOwn(p, k));
    const report = ["schema", String(Math.min(50, Object.keys(p).length)),
      field("waybillNo") ? "waybill" : "noWaybill", field("customerCode") ? "customer" : "noCustomer",
      ...recognized];
    console.info("jt.sandbox", kind, report.join("-"));
    // This alternative is only the registration test envelope. It does not
    // contain the documented fields required for a real order state change.
    if (Object.hasOwn(p, "customerCode") && field("customerCode") &&
        Object.hasOwn(p, "waybillNo") && field("waybillNo")) return "test-envelope";
    return shape;
  } catch {
    return shape;
  }
}

// Before issuing a key, the J&T portal checks connectivity to the final URL.
// Enrollment is strictly time limited and disabled with any live configuration.
// This no-storage check is separate from the signed callback handler.
async function checkEnrollment(request: Request, kind: JtKind, env: Env, now: number) {
  const reject = (status: number) =>
    Response.json({ code: "0", msg: "rejected", data: null }, { status, headers });
  if (env.JT_CALLBACK_ACCOUNT || env.JT_CALLBACK_PRIVATE_KEY) return reject(403);
  try {
    const trial = JSON.parse(env.JT_CALLBACK_REGISTRATION || "null");
    if (!Number.isSafeInteger(trial?.expires) || trial.expires <= now ||
        trial.expires - now > 30 * 60_000 || !/^[a-f0-9]{64}$/.test(trial[kind])) return reject(503);
    const time = request.headers.get("timestamp") ?? "";
    if (request.headers.get("x-vercel-ip-country") !== "BR" ||
        !request.headers.get("user-agent")?.startsWith("Apache-HttpClient/") ||
        !/^\d{13}$/.test(time) || Math.abs(Number(time) - now) > MAX_SKEW ||
        !/^[A-Za-z0-9+/]{22}==$/.test(request.headers.get("digest") ?? "")) {
      console.info("jt.sandbox", kind, "registration-format-mismatch");
      return reject(401);
    }
    const raw = await readForm(request);
    if (!raw) return reject(400);
    const shape = testPacket(kind, raw);
    console.info("jt.sandbox", kind, "enrollment:" + shape);
    if (shape !== "valid" && shape !== "test-envelope") return reject(400);
    return Response.json({ code: "1", msg: "success", data: "SUCCESS" }, { headers });
  } catch {
    return reject(400);
  }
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
  const channel = isChannel(kind, search);
  if (search && !sandbox && !channel) return failure(400, "query");
  const type = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (type !== "application/x-www-form-urlencoded") return failure(415, "format");
  if (!request.headers.get("digest") || !request.headers.get("apiAccount") ||
      !request.headers.get("timestamp")) return failure(401, "headers");
  if (channel && env.JT_CALLBACK_REGISTRATION && !env.JT_CALLBACK_ACCOUNT && !env.JT_CALLBACK_PRIVATE_KEY) {
    return checkEnrollment(request, kind, env, now);
  }
  const production = config(env.JT_CALLBACK_ACCOUNT, env.JT_CALLBACK_PRIVATE_KEY);
  const auth = sandbox ? testConfig(env, now) : production;
  if (!auth || (sandbox && (auth.account === production?.account || auth.key === production?.key)))
    return failure(503, "unconfigured");
  let events: JtEvent[];
  try {
    const body = await readForm(request);
    if (!body) return failure(400, "body");
    const issue = signatureIssue(request, body, auth, now);
    if (issue) return failure(401, sandbox ? issue + ":" + sampleShape(body, kind) : "signature");
    try {
      events = parseJtPayload(kind, JSON.parse(body));
    } catch {
      return failure(400, sandbox ? "payload:" + sampleShape(body, kind) : "payload");
    }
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
