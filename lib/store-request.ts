// Cover both connection time and a stalled response body. Parent cancellation
// (navigation or dismissal) must stay distinct from a recoverable timeout.
export async function postStoreJson<T>(path: string, body: object, parent: AbortSignal) {
  const request = new AbortController();
  const abort = () => request.abort();
  if (parent.aborted) throw new DOMException("Cancelled", "AbortError");
  const cancelled = new Promise<never>((_, reject) => {
    request.signal.addEventListener("abort", () => reject(new DOMException("Cancelled", "AbortError")), { once: true });
  });
  parent.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(abort, 15_000);
  async function send() {
    const response = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: request.signal
    });
    const data = await response.json() as T;
    return { ok: response.ok, data };
  }
  try {
    // Even a transport that ignores abort cannot complete a stale action.
    return await Promise.race([send(), cancelled]);
  } finally {
    clearTimeout(timer);
    parent.removeEventListener("abort", abort);
  }
}
