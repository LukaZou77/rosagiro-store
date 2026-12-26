const model = "4323d5f67f30037f70d59f9e5b571879a3ff49bdb8d9149bfc5e40327f3184e0";
const limit = 2_147_483_647;
const day = (time = Date.now()) => Math.floor((time - 10_800_000) / 86_400_000); // UTC-03
const dayKey = (cycle: number) => new Date(cycle * 86_400_000).toISOString().slice(0, 10);
type Action = "quote" | "prepare";

function positive(n: unknown, max = limit): n is number {
  return typeof n === "number" && Number.isSafeInteger(n) && n > 0 && n <= max;
}
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

// The caller builds this from the reviewed cart and server catalog, never from a raw form.
export function checkedCart(action: Action, body: string) {
  if (typeof body !== "string" || Buffer.byteLength(body) > 65536) throw Error();
  const cart = JSON.parse(body);
  if (!record(cart) || cart.mode !== "checkout" || cart.unit !== "units" || !positive(cart.goodsCents) ||
      !record(cart.basket) || Object.keys(cart).some(k => !["mode", "unit", "goodsCents", "basket", "profiles", "cep"].includes(k)) ||
      (action === "quote" ? typeof cart.cep !== "string" || !/^\d{8}$/.test(cart.cep) : "cep" in cart)) throw Error();
  const entries = Object.entries(cart.basket);
  if (!entries.length || entries.length > 500 || entries.some(([slug, n]) => !positive(n) || slug.length > 256 ||
      !/^[a-zA-Z0-9][a-zA-Z0-9_-]*(?:#ref-[a-zA-Z0-9._/-]+)?$/.test(slug))) throw Error();
  if ("profiles" in cart) {
    if (!record(cart.profiles) || !Object.keys(cart.profiles).length) throw Error();
    for (const [slug, p] of Object.entries(cart.profiles)) {
      if (!Object.hasOwn(cart.basket, slug) || !record(p) || Object.keys(p).length !== 6 ||
          typeof p.version !== "string" || !/^[a-f0-9]{64}$/.test(p.version) ||
          typeof p.name !== "string" || !p.name.trim() || p.name.length > 256 ||
          typeof p.volume !== "string" || p.volume.length > 256 ||
          typeof p.subcategory !== "string" || p.subcategory.length > 120 ||
          !positive(p.pieces) || (p.grams !== null && !positive(p.grams))) throw Error();
    }
  }
  return { body: JSON.stringify(cart), goodsCents: cart.goodsCents };
}

export async function readModel(response: Response, cycle: number) {
  const h = response.headers;
  // Date can be set by a proxy after midnight. Require the engine's business day too.
  if (response.status !== 200 || h.get("x-rg-model") !== model || h.get("x-rg-day") !== dayKey(cycle) || !response.body ||
      h.get("content-type")?.split(";")[0] !== "application/json" ||
      !h.get("cache-control")?.split(",").some(v => v.trim() === "no-store") ||
      day(Date.parse(h.get("date") ?? "")) !== cycle || Number(h.get("content-length")) > 1024) {
    await response.body?.cancel();
    throw Error();
  }
  const reader = response.body.getReader();
  const data = Buffer.alloc(1024);
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (length + value.length > data.length) {
      await reader.cancel();
      throw Error();
    }
    data.set(value, length);
    length += value.length;
  }
  return JSON.parse(data.toString("utf8", 0, length));
}
