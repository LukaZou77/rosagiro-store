import assert from "node:assert/strict";
import test from "node:test";
import { postStoreJson } from "./store-request";

test("a stuck response body times out without cancelling the caller or retrying the request", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const caller = new AbortController();
  let release!: (data: unknown) => void;
  const late = new Promise<unknown>(resolve => { release = resolve; });
  const request = t.mock.method(globalThis, "fetch", async () => ({ ok: true, json: () => late }));
  const result = postStoreJson("/api/customers/session", { name: "Test" }, caller.signal);
  await Promise.resolve();
  t.mock.timers.tick(15_000);
  await assert.rejects(result, { name: "AbortError" });
  assert.equal(caller.signal.aborted, false);
  assert.equal(request.mock.callCount(), 1);
  assert.equal(request.mock.calls[0].arguments[1]?.signal?.aborted, true);
  release({ customer: { id: "late" } });
  await assert.rejects(result, { name: "AbortError" });
});

test("closing a dialog cancels the pending request even if the transport ignores abort", async t => {
  const caller = new AbortController();
  const request = t.mock.method(globalThis, "fetch", () => new Promise(() => {}));
  const result = postStoreJson("/api/cart/summary", {}, caller.signal);
  caller.abort();
  await assert.rejects(result, { name: "AbortError" });
  await assert.rejects(postStoreJson("/api/cart/summary", {}, caller.signal), { name: "AbortError" });
  assert.equal(request.mock.callCount(), 1);
});

test("a manual retry gets a fresh signal and keeps the server's response", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const caller = new AbortController();
  const request = t.mock.method(globalThis, "fetch", async () => Response.json({ subtotalCents: 68940 }));
  request.mock.mockImplementationOnce(() => new Promise<Response>(() => {}));
  const first = postStoreJson("/api/cart/summary", {}, caller.signal);
  t.mock.timers.tick(15_000);
  await assert.rejects(first, { name: "AbortError" });
  const second = await postStoreJson("/api/cart/summary", {}, caller.signal);
  assert.deepEqual(second, { ok: true, data: { subtotalCents: 68940 } });
  assert.equal(request.mock.callCount(), 2);
});

test("a failed response still carries the specific validation message", async t => {
  const data = { error: "Confira os dados." };
  t.mock.method(globalThis, "fetch", async () => Response.json(data, { status: 400 }));
  assert.deepEqual(await postStoreJson("/api/customers/session", {}, new AbortController().signal), { ok: false, data });
});
