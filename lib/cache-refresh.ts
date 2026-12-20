import { after } from "next/server";

let reportedMissingContext = false;

// Keep a streaming response's background DB work alive. Assimilate lazy
// Prisma promises once, so observing the lifetime never executes SQL twice.
// No retry, fallback data or change to the cache's expiration policy here.
export function trackCacheRefresh<T>(read: PromiseLike<T>): Promise<T> {
  const result = Promise.resolve(read);
  if (process.env.VERCEL === "1") {
    try {
      after(result.then(() => undefined, () => undefined));
    } catch {
      // Scripts outside a Next request can still await the original result.
      if (!reportedMissingContext) {
        reportedMissingContext = true;
        console.warn("[cache-refresh] Background lifetime tracking unavailable");
      }
    }
  }
  return result;
}
