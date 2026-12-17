import { mercadoPagoCheckoutUrl } from "./mercado-pago-checkout-url";
import { verifyMercadoPagoPaymentEvidence } from "./mercado-pago-payment-evidence";
import type { MercadoPagoMode } from "./payments";

type LookupInput = {
  orderNumber: string;
  totalCents: number;
  existingPreferenceId: string | null;
  accessToken: string;
  mode: MercadoPagoMode;
  publicSiteOrigin: string;
  paymentsOnly?: boolean;
};

export type MercadoPagoCheckoutLookup =
  | { kind: "paid"; paymentId: string }
  | { kind: "processing"; paymentId: string }
  | { kind: "preference"; id: string; initPoint: string | null; sandboxInitPoint: string | null }
  | { kind: "in_review" }
  | { kind: "not_found" };

const review = { kind: "in_review" } as const;
const searchLimit = 50;
const processingStatuses = new Set(["pending", "in_process", "authorized", "in_mediation"]);
const failedStatuses = new Set(["cancelled", "canceled", "rejected"]);

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Provider money can be a JSON number or a decimal string. Additional nonzero
// fractional digits are not a match to an order priced in integer centavos.
function cents(value: unknown): number | null {
  if (typeof value !== "number" && typeof value !== "string") return null;
  const parts = /^(\d+)(?:\.(\d{1,2})0*)?$/.exec(String(value));
  if (!parts) return null;
  const amount = Number(parts[1]) * 100 + Number((parts[2] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(amount) ? amount : null;
}

function preferenceId(value: unknown): value is string {
  return typeof value === "string" && /^[a-zA-Z0-9_-]{1,200}$/.test(value);
}

function paymentId(value: unknown) {
  if (typeof value === "number" && !Number.isSafeInteger(value)) return null;
  if (typeof value !== "number" && typeof value !== "string") return null;
  return /^[1-9]\d{0,29}$/.test(String(value)) ? String(value) : null;
}

async function paymentSearchResult(
  page: unknown,
  input: LookupInput,
  readPayment: (id: string) => Promise<unknown>
): Promise<MercadoPagoCheckoutLookup | null> {
  // The reference example wraps one object in an array. The official SDK
  // describes the object directly. Both must prove all matches were returned.
  if (Array.isArray(page) && page.length === 1) page = page[0];
  if (!object(page) || !object(page.paging) || !Array.isArray(page.results)) return review;
  const { paging, results } = page;
  if (paging.offset !== 0 || paging.total !== results.length || results.length > searchLimit ||
      typeof paging.limit !== "number" || !Number.isSafeInteger(paging.limit) ||
      paging.limit < 1 || results.length > paging.limit) return review;

  let candidate: MercadoPagoCheckoutLookup | null = null;
  const seen = new Set<string>();
  let extraReads = 0;
  for (const row of results) {
    if (!object(row)) return review;
    const id = paymentId(row.id);
    if (!id || seen.has(id) || row.external_reference !== input.orderNumber ||
        row.currency_id !== "BRL" || cents(row.transaction_amount) !== input.totalCents ||
        typeof row.status !== "string") return review;
    if (row.metadata != null && (!object(row.metadata) ||
        (row.metadata.order_number !== undefined && row.metadata.order_number !== input.orderNumber))) return review;
    if (row.notification_url != null && row.notification_url !== `${input.publicSiteOrigin}/api/webhooks/mercado-pago`) return review;
    seen.add(id);
    const expectedMode = input.mode === "mercado_pago_live";
    if (row.live_mode !== undefined && row.live_mode !== expectedMode) return review;
    if (row.transaction_amount_refunded !== undefined && cents(row.transaction_amount_refunded) !== 0) return review;
    if (input.paymentsOnly && ((row.refunds != null && (!Array.isArray(row.refunds) || row.refunds.length > 0)) ||
        row.status_detail === "partially_refunded" || row.status === "in_mediation")) return review;
    if (failedStatuses.has(row.status)) {
      if (row.live_mode === undefined) {
        if (input.paymentsOnly && ++extraReads > 2) return review;
        // Search projections can omit the mode. Only the exact verified failure can release a retry.
        const evidence = verifyMercadoPagoPaymentEvidence(await readPayment(id), { ...input, paymentId: id });
        if (evidence !== "failed") return review;
      }
      continue;
    }
    // A candidate is a hint for a second authenticated detail read. Search
    // projections can omit live_mode; settlement must verify it on the detail.
    if (candidate) return review;
    if (row.status === "approved") {
      if ((row.captured !== undefined && row.captured !== true) ||
          (row.status_detail !== undefined && row.status_detail !== "accredited")) return review;
      candidate = { kind: "paid", paymentId: id };
    } else if (processingStatuses.has(row.status)) {
      candidate = { kind: "processing", paymentId: id };
    } else return review;
  }
  return candidate;
}

function checkoutPoint(value: unknown, mode: MercadoPagoMode, id: string) {
  const url = typeof value === "string" && mercadoPagoCheckoutUrl(value, mode);
  if (!url || !/^\/(?:checkout\/v1\/redirect|ml[a-z]\/checkout\/(?:start|pay))\/?$/.test(url.pathname) ||
      url.searchParams.size !== 1 || url.searchParams.get("pref_id") !== id || url.hash) return null;
  return url.href;
}

function preferenceIsCurrent(pref: Record<string, unknown>) {
  if (pref.preference_expired !== undefined && pref.preference_expired !== false) return false;
  if (pref.expires !== undefined && typeof pref.expires !== "boolean") return false;
  if (pref.expires && !pref.expiration_date_from && !pref.expiration_date_to) return false;
  const now = Date.now();
  for (const key of ["expiration_date_from", "expiration_date_to"] as const) {
    const value = pref[key];
    if (value == null) continue;
    const date = typeof value === "string" ? Date.parse(value) : NaN;
    if (!Number.isFinite(date) || (key === "expiration_date_from" ? date > now : date <= now)) return false;
  }
  return true;
}

function verifiedPreference(pref: unknown, id: string, input: LookupInput): MercadoPagoCheckoutLookup {
  if (!object(pref) || pref.id !== id || pref.external_reference !== input.orderNumber ||
      !preferenceIsCurrent(pref) || !Array.isArray(pref.items) || pref.items.length !== 1) return review;
  if (pref.site_id != null && pref.site_id !== "MLB") return review;
  if (pref.live_mode !== undefined && pref.live_mode !== (input.mode === "mercado_pago_live")) return review;
  if (pref.total_amount != null && cents(pref.total_amount) !== input.totalCents) return review;
  const item = pref.items[0];
  if (!object(item) || item.id !== input.orderNumber || item.quantity !== 1 ||
      item.currency_id !== "BRL" || cents(item.unit_price) !== input.totalCents) return review;
  if (pref.shipments != null && (!object(pref.shipments) ||
      (pref.shipments.mode != null && pref.shipments.mode !== "not_specified") ||
      (pref.shipments.cost != null && cents(pref.shipments.cost) !== 0))) return review;
  if (pref.metadata != null && (!object(pref.metadata) ||
      (pref.metadata.order_number !== undefined && pref.metadata.order_number !== input.orderNumber))) return review;
  const orderUrl = `${input.publicSiteOrigin}/pedido/${encodeURIComponent(input.orderNumber)}`;
  if (!object(pref.back_urls) || pref.notification_url !== `${input.publicSiteOrigin}/api/webhooks/mercado-pago`) return review;
  for (const status of ["success", "pending", "failure"]) {
    if (pref.back_urls[status] !== `${orderUrl}?mp=${status}`) return review;
  }
  const initPoint = checkoutPoint(pref.init_point, "mercado_pago_live", id);
  const sandboxInitPoint = checkoutPoint(pref.sandbox_init_point, "mercado_pago_sandbox", id);
  if (!(input.mode === "mercado_pago_live" ? initPoint : sandboxInitPoint)) return review;
  return { kind: "preference", id, initPoint, sandboxInitPoint };
}

export async function lookupMercadoPagoCheckout(input: LookupInput): Promise<MercadoPagoCheckoutLookup> {
  if (!input.orderNumber || !input.accessToken || !Number.isSafeInteger(input.totalCents) || input.totalCents < 1 ||
      (input.mode !== "mercado_pago_sandbox" && input.mode !== "mercado_pago_live")) return review;

  const signal = AbortSignal.timeout(8_000);
  async function get(path: string, params?: Record<string, string>): Promise<unknown> {
    const url = new URL(path, "https://api.mercadopago.com");
    if (params) url.search = new URLSearchParams(params).toString();
    const response = await fetch(url, {
      method: "GET", cache: "no-store", redirect: "error", signal,
      headers: { Authorization: `Bearer ${input.accessToken}` }
    });
    if (!response.ok) throw new Error("Consulta Mercado Pago indisponível.");
    return response.json();
  }

  const query = { external_reference: input.orderNumber, offset: "0", limit: String(searchLimit) };
  const page = await get("/v1/payments/search", { ...query, sort: "date_created", criteria: "desc" });
  const payment = await paymentSearchResult(page, input, id => get(`/v1/payments/${id}`));
  if (payment) return payment;
  // Background reconciliation must never open, recover or create a checkout.
  if (input.paymentsOnly) return { kind: "not_found" };

  let id = input.existingPreferenceId;
  if (id === null) {
    const page = await get("/checkout/preferences/search", query);
    if (!object(page) || !Array.isArray(page.elements) || page.total !== page.elements.length ||
        (page.next_offset !== undefined && (!Number.isSafeInteger(page.next_offset) ||
          Number(page.next_offset) < page.elements.length))) return review;
    // Preference search covers only the most recent 90 days.
    if (!page.elements.length) return { kind: "not_found" };
    const element = page.elements[0];
    if (page.elements.length !== 1 || !object(element) || !preferenceId(element.id) ||
        (element.external_reference !== undefined && element.external_reference !== input.orderNumber)) return review;
    id = element.id;
  }
  if (!preferenceId(id)) return review;
  return verifiedPreference(await get(`/checkout/preferences/${encodeURIComponent(id)}`), id, input);
}
