import "server-only";

import { setImmediate as nextTurn, setTimeout as delay } from "node:timers/promises";
import { unstable_cache } from "next/cache";
import { after } from "next/server";
import { STOREFRONT_CATALOG_CACHE_TAG } from "./cache-tags";

function isEarlyDisconnect(error: unknown) {
  if (!(error instanceof Error)) return false;
  const code = "code" in error ? error.code : undefined;
  // pg-pool nests an unexpected disconnect inside its 8 s connect timeout.
  // Never retry that timeout, a pool wait, or an authentication error.
  return code === "ECONNRESET" || code === "P1017" ||
    error.message === "Connection terminated unexpectedly";
}

async function readOnceOrReconnect<T>(read: () => Promise<T>) {
  const started = performance.now();
  try {
    return await read();
  } catch (error) {
    if (!isEarlyDisconnect(error) || performance.now() - started >= 1000) throw error;
    console.warn("[catalog-read] Early disconnect, retrying public read once");
    await delay(40 + Math.floor(Math.random() * 40));
    return read();
  }
}

let reportedMissingContext = false;

// Only for the public, single-key catalog lookups below. Never wrap mutations,
// transactions, payment settings or data that depends on a customer session.
export function cachedCatalogRead<K extends string | undefined, T>(
  load: (key: K) => Promise<T>,
  namespace: string
) {
  const queued = new Map<K, Promise<T>>();
  function refresh(key: K) {
    let result = queued.get(key);
    if (!result) {
      // Combine identical requests only before SQL starts. A subsequent read
      // after invalidation must never inherit an older in-flight snapshot.
      result = nextTurn().then(() => {
        queued.delete(key);
        return readOnceOrReconnect(() => load(key));
      });
      queued.set(key, result);
    }

    if (process.env.VERCEL === "1") {
      // Streamed components can start a refresh after the render's snapshot
      // of pending work. Track the running read even when Next serves stale data.
      try {
        after(result.then(() => undefined, () => undefined));
      } catch {
        // A script without a Next request scope can still await the real result.
        if (!reportedMissingContext) {
          reportedMissingContext = true;
          console.warn("[catalog-read] Background lifetime tracking unavailable");
        }
      }
    }
    return result;
  }

  // Keep the original loader in the cache identity, not just the shared wrapper.
  return unstable_cache(refresh, [namespace, load.toString()], {
    revalidate: 300,
    tags: [STOREFRONT_CATALOG_CACHE_TAG]
  });
}
