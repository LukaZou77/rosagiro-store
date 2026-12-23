import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { receiveJtCallback, type JtRow } from "./jt-callback";

const now = Date.now();
const live = { account: "1230001", key: randomBytes(24).toString("hex") };
const demo = { account: "9870002", key: randomBytes(24).toString("hex"), expires: now + 60000 };
const env = {
  JT_CALLBACK_ACCOUNT: live.account, JT_CALLBACK_PRIVATE_KEY: live.key,
  JT_CALLBACK_SANDBOX: JSON.stringify(demo)
};
const first = { scanTime: "2025-11-11 11:11:11", scanType: "Coletado", scanCode: "10" };
const second = { scanTime: "2025-11-11 12:12:12", scanType: "Em transferência", scanCode: "50" };
const tracking = { billCode: "TEST123456", details: [first, second] };
const raw = JSON.stringify(tracking, null, 2);
function post(body = raw, account = live, search = "", timestamp = now) {
  return new Request("https://example.invalid/api/jt/tracking" + search, {
    method: "POST", body: new URLSearchParams({ bizContent: body }),
    headers: {
      apiAccount: account.account,
      digest: createHash("md5").update(body + account.key).digest("base64"),
      timestamp: String(timestamp)
    }
  });
}
const neverWrite = async () => { throw new Error("unexpected write"); };
const submit = (req: Request, save: (rows: JtRow[]) => Promise<void> = neverWrite) =>
  receiveJtCallback(req, "tracking", save, env, now);

test("one callback saves all scans atomically, retry keys survive batch changes", async () => {
  const seen: JtRow[][] = [];
  async function save(rows: JtRow[]) { seen.push(rows); }
  const ack = await submit(post(), save);
  assert.equal(ack.status, 200);
  assert.deepEqual(await ack.json(), { code: "1", msg: "success", data: "SUCCESS" });
  await submit(post(JSON.stringify({ ...tracking, details: [{ ...second, desc: "internal" }] }),
    live, "", now - 2000), save);
  assert.equal(seen[0].length, 2);
  assert.notEqual(seen[0][0].eventKey, seen[1][0].eventKey);
  assert.equal(seen[0][1].eventKey, seen[1][0].eventKey);
  assert.equal(JSON.stringify(seen).includes("internal"), false);
  assert.equal(JSON.stringify(seen).includes(live.account), false);
  assert.equal(JSON.stringify(seen).includes(live.key), false);
});

test("wrong account, signature, timestamp and unsigned messages fail before writes", async () => {
  let count = 0;
  for (const [name, value] of [
    ["apiAccount", "567"], ["digest", "invalid"], ["timestamp", "no"],
    ["timestamp", String(now - 300001)], ["timestamp", String(now + 300001)],
    ["digest", post(JSON.stringify(tracking)).headers.get("digest")!],
    ["digest", ""]
  ]) {
    const req = post();
    req.headers.set(name, value);
    const response = await submit(req, async () => { count++; });
    assert.equal(response.status, 401);
    assert.equal((await response.json()).code, "0");
  }
  assert.equal(count, 0);
});

test("no live credentials and storage errors cannot acknowledge success", async () => {
  const missing = await receiveJtCallback(post(), "tracking", neverWrite, {}, now);
  assert.equal(missing.status, 503);
  const failed = await submit(post());
  assert.equal(failed.status, 503);
  assert.equal((await failed.json()).code, "0");
});

test("isolated tests never write or authorize another environment", async () => {
  let writes = 0;
  const save = async () => { writes++; };
  const sandbox = () => post(raw, demo, "?sandbox=1");
  assert.equal((await submit(sandbox(), save)).status, 200);
  assert.equal((await submit(post(raw, demo), save)).status, 401);
  assert.equal((await submit(post(raw, live, "?sandbox=1"), save)).status, 401);
  assert.equal((await submit(post(raw, live, "?sandbox=yes"), save)).status, 400);
  assert.equal((await receiveJtCallback(sandbox(), "tracking", save, env, demo.expires)).status, 503);
  assert.equal(writes, 0);
});

test("valid status and weight, wrong route, malformed and mixed batch", async () => {
  const samples = {
    status: { jtOrderId: "TEST0001", time: first.scanTime, scanType: "1" },
    weight: { billCode: tracking.billCode, packageInsideChargeWeight: 11.5 }
  };
  const saved: JtRow[] = [];
  const save = async (rows: JtRow[]) => { saved.push(...rows); };
  for (const kind of ["status", "weight"] as const) {
    const body = JSON.stringify(samples[kind]);
    const ok = await receiveJtCallback(post(body), kind, save, env, now);
    assert.equal(ok.status, 200);
    assert.equal((await submit(post(body), save)).status, 400);
  }
  assert.equal((await submit(post("{"), save)).status, 400);
  assert.equal((await submit(post(JSON.stringify({ ...tracking, details: [first, {}] })), save)).status, 400);
  assert.deepEqual(saved.map(row => row.kind), ["status", "weight"]);
});

test("temporary registration transport confirms only a scoped, fresh test example, without writes", async () => {
  let writes = 0;
  const save = async () => { writes++; };
  const nonce = randomBytes(24).toString("hex");
  const challenge = "?registration=" + nonce;
  const trial = {
    JT_CALLBACK_REGISTRATION: JSON.stringify({
      expires: now + 1200000,
      tracking: createHash("sha256").update("jt-registration:tracking:" + nonce).digest("hex")
    })
  };
  const sample = () => post(raw, demo, challenge);
  const receive = (request: Request, settings = trial, instant = now) =>
    receiveJtCallback(request, "tracking", save, settings, instant);
  assert.equal((await receive(sample())).status, 200);
  assert.equal((await receive(sample(), {...env, ...trial})).status, 403);
  assert.equal((await receive(sample(), trial, now + 1200000)).status, 403);
  assert.equal((await receive(sample(), trial, now + 300001)).status, 401);
  assert.equal((await receive(post(raw, demo, "?registration=" + "a".repeat(48)))).status, 403);
  assert.equal((await receive(post("{}", demo, challenge))).status, 400);
  assert.equal((await receive(post(raw, demo))).status, 200);
  assert.equal((await receive(post(raw + " ", demo))).status, 503);
  assert.equal((await receive(post(raw, live))).status, 503);
  assert.equal((await receive(post(raw, demo), { ...env, ...trial })).status, 401);
  assert.equal((await receive(post(raw, demo, "", now + 600001), trial, now + 600001)).status, 503);
  const ephemeral = { JT_CALLBACK_REGISTRATION: JSON.stringify({ expires: now + 1000000,
    status: createHash("sha256").update("jt-registration:status:" + nonce).digest("hex") }) };
  const shape = JSON.stringify({ waybillNo: "DEMO-1", customerCode: "TEST" });
  assert.equal((await receiveJtCallback(post(shape, demo), "status", save, ephemeral, now)).status, 503);
  assert.equal((await receiveJtCallback(post(shape, demo, challenge), "status", save, ephemeral, now)).status, 200);
  assert.equal((await receiveJtCallback(post(shape, demo), "status", save, ephemeral, now)).status, 200);
  assert.equal((await receiveJtCallback(post(shape, live), "status", save, env, now)).status, 400);
  const unsigned = sample();
  unsigned.headers.delete("digest");
  assert.equal((await receive(unsigned)).status, 401);
  assert.equal((await receiveJtCallback(sample(), "weight", save, trial, now)).status, 403);
  assert.equal(writes, 0);
});

test("rejects oversized, ambiguous and unsupported bodies", async () => {
  assert.equal((await submit(post("x".repeat(524289)))).status, 400);
  const p = post();
  const repeated = new Request(p.url, { method: "POST", headers: p.headers,
    body: new URLSearchParams([["bizContent", raw], ["bizContent", raw]]) });
  assert.equal((await submit(repeated)).status, 400);
  p.headers.set("Content-Type", "application/json");
  assert.equal((await submit(p)).status, 415);
  assert.equal((await submit(new Request(p.url))).status, 405);
});
