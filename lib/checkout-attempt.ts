import { createHash } from "node:crypto";
import { parseBrazilianDocument } from "./brazilian-document";
import { checkoutAttemptIdFromDigest, checkoutAttemptIdPattern, checkoutRecoveryKeyPattern } from "./checkout-recovery-key";

export type CheckoutAttempt = { id: string; requestHash: string };

export class CheckoutAttemptError extends Error {
  constructor(message: string, public status = 409) {
    super(message);
  }
}

export class CheckoutRejectedError extends CheckoutAttemptError {}

const text = (value: unknown) => String(value ?? "").trim();
const digits = (value: unknown) => text(value).replace(/\D/g, "");
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

export function checkoutRecoveryAttemptId(payload: unknown): string | null {
  const data = record(payload);
  if (!("checkoutRecoveryKey" in data)) return null;
  const key = data.checkoutRecoveryKey;
  if (typeof key !== "string" || !checkoutRecoveryKeyPattern.test(key)) {
    throw new CheckoutAttemptError("Não foi possível verificar esta tentativa de pedido.", 400);
  }
  // Derive the identifier from the secret. An attempt ID alone cannot authorize recovery.
  const id = checkoutAttemptIdFromDigest(Uint8Array.from(createHash("sha256").update(key).digest()));
  if (text(data.checkoutAttemptId).toLowerCase() !== id) {
    throw new CheckoutAttemptError("Não foi possível verificar esta tentativa de pedido.", 400);
  }
  return id;
}

// Bind the unguessable attempt ID to the original buyer/cart, without storing another
// copy of their contact data. Attribution is deliberately not part of purchase identity.
export function checkoutAttemptFromPayload(payload: unknown): CheckoutAttempt {
  const data = record(payload);
  const id = text(data.checkoutAttemptId).toLowerCase();
  if (!checkoutAttemptIdPattern.test(id)) {
    throw new CheckoutAttemptError("Atualize o checkout antes de enviar o pedido. Seu carrinho foi mantido.", 400);
  }
  const customer = record(data.customer);
  // Keep the prior hash for CPF attempts, including saved attempts with an older document format.
  const documentNumber = parseBrazilianDocument(customer.cpf)?.number ?? digits(customer.cpf);
  const address = record(data.address);
  const freight = record(data.freight);
  const items = Array.isArray(data.items) ? data.items.map((value) => {
    const item = record(value);
    return { slug: text(item.slug), quantity: Number(item.quantity) };
  }).sort((a, b) => a.slug.localeCompare(b.slug) || a.quantity - b.quantity) : [];
  const identity = {
    items,
    ...("proposalToken" in data ? { proposalToken: text(data.proposalToken) } : {}),
    ...(typeof data.reviewedSubtotalCents === "number" ? { reviewedSubtotalCents: data.reviewedSubtotalCents } : {}),
    customer: {
      name: text(customer.name), email: text(customer.email).toLowerCase(),
      phone: digits(customer.phone), cpf: documentNumber
    },
    address: {
      cep: digits(address.cep), state: text(address.state).toUpperCase(),
      city: text(address.city), district: text(address.district), street: text(address.street),
      number: text(address.number), complement: text(address.complement)
    },
    paymentMethod: text(data.paymentMethod).toUpperCase(),
    freightSeparateAccepted: data.freightSeparateAccepted === true,
    // Replays precede payload validation. Only an explicit JT with a quote can
    // reuse an older implicit JT identity. Keep legacy separate payments intact.
    ...(data.deliveryMode === undefined || (data.deliveryMode === "JT" && data.freight !== undefined)
      ? {} : { deliveryMode: data.deliveryMode }),
    ...(data.separateFreightAccepted !== undefined ||
        (data.freightSeparateAccepted !== undefined && data.freightSeparateAccepted !== true)
      ? { invalidFreightConsent: true } : {}),
    ...(data.freight === undefined ? {} : {
      freight: { cep: digits(freight.cep), freteCentavos: freight.freteCentavos, prazoDias: freight.prazoDias }
    })
  };
  return { id, requestHash: createHash("sha256").update(JSON.stringify(identity)).digest("hex") };
}
