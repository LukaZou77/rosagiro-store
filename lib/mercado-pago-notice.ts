// Separate namespaces prevent an unauthenticated delivery from occupying a
// signed event's idempotency key. The prefix is controlled by this server.
export const legacyReceiptPrefix = "mp-ipn:";
export const rejectedNoticePrefix = "mp-rejected:";

export function legacyReceipt(url: URL, payload: Record<string, unknown>) {
  const topic = url.searchParams.get("topic");
  const id = url.searchParams.get("id");
  if ((topic !== "payment" && topic !== "merchant_order") || !id || !/^[1-9]\d{0,29}$/.test(id) ||
      url.searchParams.size !== 2 || Object.keys(payload).length !== 2 || payload.topic !== topic) return null;

  // Only the two observed IPN shapes. Never follow the supplied resource URL.
  const resource = topic === "payment" ? id : "https://api.mercadolibre.com/merchant_orders/" + id;
  if (payload.resource !== resource) return null;
  return { dedupeKey: legacyReceiptPrefix + topic + ":" + id, topic, id };
}

export function noticeKind(event: { dedupeKey: string; signatureValid: boolean; processedAt: Date | null }) {
  if (event.signatureValid) return event.processedAt ? "processed" : "pending";
  if (event.dedupeKey.startsWith(legacyReceiptPrefix)) return "legacy";
  if (event.dedupeKey.startsWith(rejectedNoticePrefix)) return "rejected";
  // Old rows lumped IPNs and actual verification failures together.
  return "historical";
}
