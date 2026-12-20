import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { STOREFRONT_CATALOG_CACHE_TAG, STORE_PROFILE_CACHE_TAG } from "./cache-tags";

const lifetimes: Promise<unknown>[] = [];
const policies = new Map<string, unknown>();
let executed = 0;
let query: () => Promise<unknown>;
function lazyRead() {
  return {
    then(resolve: (value: unknown) => void, reject: (error: unknown) => void) {
      executed++;
      return query().then(resolve, reject);
    }
  };
}

mock.module("next/server", { exports: {
  after: (lifetime: Promise<unknown>) => { lifetimes.push(lifetime); }
} });
mock.module("next/cache", { exports: {
  unstable_cache: (load: unknown, keys: string[], options: unknown) => {
    policies.set(keys[0], options);
    return load;
  }
} });
mock.module(new URL("./db.ts", import.meta.url).href, { exports: { prisma: {
  category: { findMany: lazyRead },
  product: { groupBy: lazyRead },
  storeProfile: { findUnique: lazyRead }
} } });
const { getCategories, getSubcategoryOptionsForCategory } = await import("./catalog");
const { getStoreProfile } = await import("./store-profile");

const originalVercel = process.env.VERCEL;
beforeEach(() => {
  process.env.VERCEL = "1";
  executed = 0;
  lifetimes.length = 0;
});
afterEach(() => {
  if (originalVercel === undefined) delete process.env.VERCEL;
  else process.env.VERCEL = originalVercel;
});

for (const [key, tag, read, value] of [
  ["storefront-categories", STOREFRONT_CATALOG_CACHE_TAG, getCategories, []],
  ["storefront-category-subcategories", STOREFRONT_CATALOG_CACHE_TAG,
    () => getSubcategoryOptionsForCategory("rosto"), []],
  ["store-profile", STORE_PROFILE_CACHE_TAG, getStoreProfile, { id: "main", legalName: "Teste" }]
] as const) {
  test(key + " keeps the refresh alive and executes a lazy read once", async () => {
    assert.deepEqual(policies.get(key), { revalidate: 3600, tags: [tag] });
    let finish!: (value: unknown) => void;
    const deferred = new Promise<unknown>(resolve => { finish = resolve; });
    query = () => deferred;
    const result = read();
    assert.equal(lifetimes.length, 1);
    let finished = false;
    const tracked = lifetimes[0].then(() => { finished = true; });
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(executed, 1);
    assert.equal(finished, false);
    finish(value);
    if (key === "store-profile") assert.partialDeepStrictEqual(await result, value);
    else assert.deepEqual(await result, []);
    await tracked;
    assert.equal(finished, true);
    assert.equal(executed, 1);
  });

  test(key + " propagates a DB failure without retries or substitute data", async () => {
    const error = new Error("Connection terminated due to connection timeout");
    query = async () => { throw error; };
    await assert.rejects(async () => read(), caught => caught === error);
    assert.equal(executed, 1);
    assert.deepEqual(await Promise.all(lifetimes), [undefined]);
  });
}
