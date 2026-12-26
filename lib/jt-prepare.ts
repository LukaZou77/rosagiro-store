import "server-only";
import { freightRequest } from "./jt-transport";
import { readProfiles, transport, type Profiles } from "./jt-profiles";
import { createHash } from "node:crypto";
import { after } from "next/server";
import type { CartSummary } from "./cart-summary";
import { isJtCheckoutEnabled, validJtItems } from "./jt-freight";
import { MAX_WHOLESALE_ORDER_TOTAL_CENTS } from "./wholesale-order";

// Best effort, per server process. Never queue work ahead of a real quote.
const inFlight = new Set<string>();
const recent = new Map<string, number>();
const starts: number[] = [];
const MAX_CONCURRENT = 64;
const MAX_PER_SECOND = 200;
const MAX_RECENT = 2048;

async function prepare(port: number, entries: [string, number][], goodsCents: number, profiles: Profiles | null | undefined) {
  const extra = transport(profiles);
  if (!extra) return;
  if (!isJtCheckoutEnabled() || inFlight.size >= MAX_CONCURRENT) return;
  const now = Date.now();
  while (starts.length && starts[0] <= now - 1000) starts.shift();
  if (starts.length >= MAX_PER_SECOND) return;
  // Keep only a fixed-size fingerprint, even when a cart contains hundreds of items.
  const key = createHash("sha256").update(JSON.stringify([port, goodsCents, [...entries].sort(), extra])).digest("hex");
  if (inFlight.has(key) || (recent.get(key) ?? 0) > now) return;
  inFlight.add(key);
  starts.push(now);
  try {
    const response = await freightRequest(port,"prepare", {
      basket: Object.fromEntries(entries), unit: "units", mode: "checkout", goodsCents, ...extra
    });
    if (response.ok && (await response.json())?.ready === true) {
      recent.delete(key);
      recent.set(key, Date.now() + 5000);
      if (recent.size > MAX_RECENT) recent.delete(recent.keys().next().value!);
    }
  } catch {
    // A cold quote still performs all normal validation and packing.
  } finally {
    inFlight.delete(key);
  }
}

export function scheduleJtPacking(items: unknown, cart: CartSummary) {
  if (!isJtCheckoutEnabled() || !cart.packageReady || cart.error || !validJtItems(items) ||
      cart.lines.length !== items.length || !Number.isSafeInteger(cart.subtotalCents) ||
      cart.subtotalCents < 1 || cart.subtotalCents > MAX_WHOLESALE_ORDER_TOTAL_CENTS) return;
  const port = Number(process.env.RG_FREIGHT_PORT || "49648");
  if (!Number.isInteger(port) || port < 1024 || port > 65535) return;
  const entries: [string, number][] = [];
  for (const [i, line] of cart.lines.entries()) {
    if (!line.available || !line.packageValid || line.slug !== items[i].slug ||
        line.quantity !== items[i].quantity || line.requestedQuantity !== line.quantity) return;
    entries.push([line.slug, line.quantity]);
  }
  const goodsCents = cart.subtotalCents;
  try {
    const profiles = readProfiles(cart);
    after(() => prepare(port, entries, goodsCents, profiles));
  } catch {
    // No request lifecycle (e.g. a standalone route invocation). Never delay or fail summary.
  }
}
