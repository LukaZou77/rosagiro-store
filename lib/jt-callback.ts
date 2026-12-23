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
        "time", "height", "length", "width", "packageInsideChargeWeight", "weight", "data",
        "code", "msg", "orderId", "orderStatus", "status", "orderNo", "orderCode", "waybillCode",
        "waybillNo", "billNo", "trackingNo", "logisticId", "txLogisticId", "bizContent", "list",
        "orders", "order", "orderList", "logistics", "detail", "orderInfos", "orderInfo", "scanTime",
        "statusCode", "statusTime", "orderTime", "eventType", "eventTime", "timestamp", "carrierCode",
        "customerCode", "customerOrderId", "logisticsId", "trackingNumber", "orderStatusList"];
      const present = keys.filter(k => Object.hasOwn(sample, k));
      const scan = Array.isArray(sample.details) && sample.details[0];
      if (scan && typeof scan === "object") {
        if (scan.billCode && scan.billCode !== sample.billCode) present.push("differentBill");
        if ("scanTime" in scan) present.push("scanTime");
        if ("scanType" in scan) present.push("eventType");
        if ("scanCode" in scan) present.push("eventCode");
      }
      return present.join("-") || ("unknown-" + Math.min(50, Object.keys(sample).length));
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

// The registration console sends the same static test packet twice, once
// during a scoped sandbox trial, then to the unsuffixed URL before issuing
// production credentials. Only an exact duplicate of an observed test packet
// can be acknowledged in this short window. Live routes never consult it.
const samples = new Map<JtKind, { fingerprint: string; expires: number }>();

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

async function registrationTest(request: Request, kind: JtKind, challenge: string | undefined, env: Env, now: number) {
  const reject = (status: number) =>
    Response.json({ code: "0", msg: "rejected", data: null }, { status, headers });
  if (env.JT_CALLBACK_ACCOUNT || env.JT_CALLBACK_PRIVATE_KEY) return reject(403);
  try {
    const trial = JSON.parse(env.JT_CALLBACK_REGISTRATION || "null");
    if (!Number.isSafeInteger(trial?.expires) || trial.expires <= now ||
        trial.expires - now > 30 * 60_000 || !/^[a-f0-9]{64}$/.test(trial[kind])) return reject(challenge ? 403 : 503);
    if (challenge) {
      const reference = sha256("jt-registration:" + kind + ":" + challenge);
      if (!timingSafeEqual(Buffer.from(trial[kind]), Buffer.from(reference))) return reject(403);
    }
    const time = request.headers.get("timestamp") ?? "";
    const digest = request.headers.get("digest") ?? "";
    const account = request.headers.get("apiAccount") ?? "";
    if (!/^\d{13}$/.test(time) || Math.abs(Number(time) - now) > MAX_SKEW ||
        !/^[A-Za-z0-9+/]{22}==$/.test(digest)) return reject(401);
    const raw = await readForm(request);
    if (!raw) return reject(400);
    const fingerprint = sha256(JSON.stringify([trial[kind], kind, account, digest, raw]));
    if (challenge) {
      const shape = testPacket(kind, raw);
      console.info("jt.sandbox", kind, "registration:" + shape);
      if (shape !== "valid" && shape !== "test-envelope") return reject(400);
      samples.set(kind, { fingerprint, expires: Math.min(now + 600000, trial.expires) });
    } else {
      const record = samples.get(kind);
      if (!record || record.expires <= now || !timingSafeEqual(Buffer.from(record.fingerprint), Buffer.from(fingerprint))) {
        console.info("jt.sandbox", kind, record ? "sample-different" : "sample-not-in-memory");
        return reject(503);
      }
      console.info("jt.sandbox", kind, "same-sandbox-test-packet");
    }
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
  const challenge = /^\?registration=([a-f0-9]{48})$/.exec(search)?.[1];
  if (search && !sandbox && !challenge) return failure(400, "query");
  const type = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (type !== "application/x-www-form-urlencoded") return failure(415, "format");
  if (!request.headers.get("digest") || !request.headers.get("apiAccount") ||
      !request.headers.get("timestamp")) return failure(401, "headers");
  if (challenge || (!search && env.JT_CALLBACK_REGISTRATION && !env.JT_CALLBACK_ACCOUNT && !env.JT_CALLBACK_PRIVATE_KEY)) {
    return registrationTest(request, kind, challenge, env, now);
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
