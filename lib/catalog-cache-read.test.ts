import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { STOREFRONT_CATALOG_CACHE_TAG } from "./cache-tags";

let tracked: Promise<unknown>[];
let hasRequest: boolean;
mock.module("next/server", { exports: {
  after: (task: Promise<unknown>) => {
    if (!hasRequest) throw new Error("No request context");
    tracked.push(task);
  }
} });
mock.module("next/cache", { exports: {
  unstable_cache: (fn: unknown, keys: string[], options: unknown) => {
    assert.ok(keys[0] && keys[1]);
    assert.deepEqual(options, { revalidate: 300, tags: [STOREFRONT_CATALOG_CACHE_TAG] });
    return fn;
  }
} });
const { cachedCatalogRead } = await import("./catalog-cache-read");

const originalVercel = process.env.VERCEL;
beforeEach(() => {
  process.env.VERCEL = "1";
  tracked = [];
  hasRequest = true;
});
afterEach(() => {
  if (originalVercel === undefined) delete process.env.VERCEL;
  else process.env.VERCEL = originalVercel;
});

test("same-key bursts share one read but each response tracks its lifetime", async () => {
  const calls: Array<string | undefined> = [];
  const read = cachedCatalogRead(async (key?: string) => {
    calls.push(key);
    return key;
  }, "public");
  const other = cachedCatalogRead(async (key: string) => "brand:" + key, "brand");
  const reads = [read("a"), read("a"), read(undefined), read(""), other("a")];
  assert.equal(tracked.length, reads.length);
  assert.deepEqual(await Promise.all(reads), ["a", "a", undefined, "", "brand:a"]);
  assert.deepEqual(calls, ["a", undefined, ""]);
  assert.deepEqual(await Promise.all(tracked), Array(5).fill(undefined));
  await read("a");
  assert.equal(calls.length, 4);
});

test("a later lookup never joins a query that has already started", async () => {
  let start!: () => void;
  let finish!: (result: string) => void;
  const started = new Promise<void>((resolve) => { start = resolve; });
  const old = new Promise<string>((resolve) => { finish = resolve; });
  let calls = 0;
  const read = cachedCatalogRead(async (slug: string) => {
    if (++calls > 1) return "new:" + slug;
    start();
    return old;
  }, "product");
  const first = read("a");
  await started;
  const second = read("a");
  finish("old");
  assert.deepEqual(await Promise.all([first, second]), ["old", "new:a"]);
});

test("only an early connection loss retries once, including shared calls", async () => {
  for (const err of [
    new Error("Connection terminated unexpectedly"),
    Object.assign(new Error("reset"), { code: "ECONNRESET" }),
    Object.assign(new Error("closed"), { code: "P1017" })
  ]) {
    let count = 0;
    const read = cachedCatalogRead(async (slug: string) => {
      if (++count === 1) throw err;
      return slug;
    }, "brand");
    assert.deepEqual(await Promise.all([read("x"), read("x")]), ["x", "x"]);
    assert.equal(count, 2);
  }
});

test("a failed retry propagates to Next and never poisons a future read", async () => {
  const err = new Error("Connection terminated unexpectedly");
  let count = 0;
  const read = cachedCatalogRead(async (slug: string) => {
    if (++count <= 2) throw err;
    return slug;
  }, "product");
  await assert.rejects(read("a"), (caught) => caught === err);
  assert.equal(count, 2);
  assert.deepEqual(await Promise.all(tracked), [undefined]);
  assert.equal(await read("a"), "a");
});

test("connection timeouts, queue waits, authentication and business errors propagate once", async () => {
  for (const err of [
    new Error("Connection terminated due to connection timeout", {
      cause: new Error("Connection terminated unexpectedly")
    }),
    new Error("timeout exceeded when trying to connect"),
    Object.assign(new Error("Authentication timed out"), { code: "08P01" }),
    Object.assign(new Error("invalid credentials"), { code: "P1000" }),
    new Error("validation failed")
  ]) {
    let calls = 0;
    const read = cachedCatalogRead(async () => { calls++; throw err; }, "public");
    await assert.rejects(read("a"), (caught) => caught === err);
    assert.equal(calls, 1);
  }
});

test("a slow disconnect does not add another full connection wait", async (t) => {
  let now = 10;
  t.mock.method(performance, "now", () => now);
  let calls = 0;
  const read = cachedCatalogRead(async () => {
    calls++;
    now += 1000;
    throw new Error("Connection terminated unexpectedly");
  }, "public");
  await assert.rejects(read("a"), /terminated unexpectedly/);
  assert.equal(calls, 1);
});

test("non-Vercel and missing request scopes preserve valid results and errors", async () => {
  const read = cachedCatalogRead(async (slug: string) => {
    if (slug === "invalid") throw new Error("invalid");
    return null;
  }, "product");
  delete process.env.VERCEL;
  assert.equal(await read("not-found"), null);
  hasRequest = false;
  process.env.VERCEL = "1";
  assert.equal(await read("not-found"), null);
  await assert.rejects(read("invalid"), /invalid/);
  assert.equal(tracked.length, 0);
});
