// The business report, operations and readiness load together on /admin.
// Limit their combined fan-out per worker, without changing the shared pg
// pool or making checkout and payment requests wait on this queue.
const limit = 3;
let active = 0;
const waiting = new Set<() => void>();

async function acquire() {
  if (active < limit) {
    active++;
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const grant = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      waiting.delete(grant);
      reject(new Error("Dashboard read queue timed out"));
    }, 8_000);
    waiting.add(grant);
  });
}

function release() {
  const next = waiting.values().next().value;
  if (!next) {
    active--;
    return;
  }
  waiting.delete(next);
  next();
}

// Wait for all sibling groups too. Never occupy a pool slot while waiting
// for a nested group to acquire slots of its own.
export async function finishDashboardReads<const T extends readonly Promise<unknown>[]>(reads: T) {
  const results = await Promise.allSettled(reads);
  return results.map(result => {
    if (result.status === "rejected") throw result.reason;
    return result.value;
  }) as { -readonly [K in keyof T]: Awaited<T[K]> };
}

// Factories keep even eager requests from starting before a slot is free.
export async function dashboardReads<const T extends readonly (() => Promise<unknown>)[]>(
  reads: T, { limitConcurrency = true } = {}
) {
  type Values = { -readonly [K in keyof T]: Awaited<ReturnType<T[K]>> };
  if (!limitConcurrency) return await Promise.all(reads.map(read => read())) as Values;
  let failed = false;
  return await finishDashboardReads(reads.map(async read => {
    try {
      await acquire();
      try {
        if (!failed) return await read();
      } finally {
        release();
      }
    } catch (error) {
      failed = true;
      throw error;
    }
  })) as Values;
}
