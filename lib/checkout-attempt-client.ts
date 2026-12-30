import { backupGuardKey, coordinateCheckout, readBackup, type CheckoutBackup, type CheckoutWriter } from "@/lib/checkout-browser-store";
import { mercadoPagoCheckoutUrl } from "@/lib/mercado-pago-checkout-url";
import type { CheckoutInput } from "@/lib/orders";
import { isPaymentMethod } from "@/lib/payments";
import { isCollectionStatus, matchesDeliveryCep } from "@/lib/freight-policy";
import { bytesToHex, checkoutAttemptIdFromDigest, checkoutAttemptIdPattern, checkoutRecoveryKeyPattern } from "@/lib/checkout-recovery-key";

const sharedReceiptLifetimeMs = 24 * 60 * 60 * 1_000;
const orderNumberPattern = /^RG-[A-Z0-9-]{1,60}$/;

type CheckoutPayload = Pick<CheckoutInput, "items" | "customer" | "address" | "deliveryMode" | "freightSeparateAccepted" | "freight" | "paymentMethod" | "attribution">
  & Partial<Pick<CheckoutInput, "reviewedSubtotalCents">>;

export type CheckoutAttempt = CheckoutPayload & { checkoutAttemptId: string };

type ConfirmedOrder = {
  orderNumber: string;
  redirectTo: string;
  externalRedirect: boolean;
  paymentPending: boolean;
};

type SessionRecovery =
  | PendingSessionRecovery
  | { status: "confirmed"; order: ConfirmedOrder; attemptId?: string }
  | { status: "unreadable" };

type PendingSessionRecovery = { status: "pending"; attempt: CheckoutAttempt; shared?: true; conflict?: true };

type SharedPending = {
  status: "pending";
  attemptId: string;
  checkoutRecoveryKey: string;
  items: CheckoutPayload["items"];
};

type SharedRecovery = SharedPending | { status: "confirmed"; orderNumber: string; expiresAt: number };
type StoredSharedRecovery = SharedRecovery | { status: "unreadable" };

type CheckoutRecovery = SessionRecovery | { status: "resume"; reference: SharedPending };

type CheckoutResult =
  | { status: "confirmed"; order: ConfirmedOrder; message?: string; firstHandoff?: true }
  | { status: "rejected"; message: string }
  | { status: "conflict" }
  | { status: "unknown" };

type RecoverySnapshot = { recovery: CheckoutRecovery | null; persisted: boolean; ready: boolean };

const serverSnapshot: RecoverySnapshot = { recovery: null, persisted: false, ready: false };
const emptySnapshot: RecoverySnapshot = { recovery: null, persisted: true, ready: true };
const storageUnavailable: RecoverySnapshot = { ...emptySnapshot, persisted: false };
function asRecord(value: unknown) {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function readConfirmedOrder(value: unknown): ConfirmedOrder | null {
  const data = asRecord(value);
  if (!data) return null;
  const { orderNumber, redirectTo, externalRedirect, paymentPending = false } = data;
  if (
    typeof orderNumber !== "string" || !orderNumberPattern.test(orderNumber) ||
    typeof redirectTo !== "string" || typeof externalRedirect !== "boolean" || typeof paymentPending !== "boolean"
  ) return null;

  const orderHref = `/pedido/${orderNumber}`;
  if (paymentPending && (externalRedirect || redirectTo !== orderHref)) return null;
  if (externalRedirect) {
    if (!mercadoPagoCheckoutUrl(redirectTo)) return null;
  } else if (redirectTo !== orderHref && redirectTo !== `/pagamento-simulado/${orderNumber}`) {
    return null;
  }

  return { orderNumber, redirectTo, externalRedirect, paymentPending };
}

function isCheckoutItems(value: unknown): value is CheckoutPayload["items"] {
  return Array.isArray(value) && value.length > 0 && value.every((line: unknown) => {
    const item = asRecord(line);
    return typeof item?.slug === "string" && item.slug.trim().length > 0 &&
      typeof item.quantity === "number" && Number.isInteger(item.quantity) && item.quantity > 0;
  });
}

function validSavedDelivery(attempt: Record<string, unknown>, cep: unknown) {
  if ("separateFreightAccepted" in attempt) return false;
  const { deliveryMode, freight, freightSeparateAccepted } = attempt;
  if (isCollectionStatus(deliveryMode)) return freight === undefined && freightSeparateAccepted === undefined;
  if (deliveryMode === undefined && freight === undefined) return freightSeparateAccepted === true;
  return (deliveryMode === undefined || deliveryMode === "JT") && freightSeparateAccepted === undefined &&
    matchesDeliveryCep(freight, cep);
}

function readSessionRecovery(value: string): SessionRecovery {
  try {
    const data = asRecord(JSON.parse(value));
    if (data?.status === "confirmed") {
      const order = readConfirmedOrder(data.order);
      if (order) return typeof data.attemptId === "string" && checkoutAttemptIdPattern.test(data.attemptId)
        ? { status: "confirmed", order, attemptId: data.attemptId } : { status: "confirmed", order };
    }
    if (data?.status === "pending") {
      const attempt = asRecord(data.attempt);
      const customer = asRecord(attempt?.customer);
      const address = asRecord(attempt?.address);
      const attribution = asRecord(attempt?.attribution);
      if (
        attempt && typeof attempt.checkoutAttemptId === "string" && checkoutAttemptIdPattern.test(attempt.checkoutAttemptId) &&
        isCheckoutItems(attempt.items) &&
        customer && [customer.name, customer.email, customer.phone, customer.cpf].every((field) => typeof field === "string") &&
        address && [address.cep, address.state, address.city, address.district, address.street, address.number]
          .every((field) => typeof field === "string") &&
        (address.complement === undefined || typeof address.complement === "string") &&
        validSavedDelivery(attempt, address.cep) &&
        typeof attempt.paymentMethod === "string" && isPaymentMethod(attempt.paymentMethod) &&
        (attempt.attribution === undefined || (attribution && Object.values(attribution).every((field) => typeof field === "string")))
      ) {
        return {
          status: "pending", attempt: data.attempt as CheckoutAttempt,
          ...(data.shared === true ? { shared: true } : {}),
          ...(data.conflict === true ? { conflict: true } : {})
        };
      }
    }
  } catch {
    // Keep a damaged recovery record from being mistaken for permission to send a new order.
  }
  return { status: "unreadable" };
}

function readSharedRecovery(value: string): StoredSharedRecovery {
  try {
    const data = asRecord(JSON.parse(value));
    if (data?.status === "confirmed" && typeof data.orderNumber === "string" && orderNumberPattern.test(data.orderNumber) &&
      typeof data.expiresAt === "number" && Number.isSafeInteger(data.expiresAt)) {
      return { status: "confirmed", orderNumber: data.orderNumber, expiresAt: data.expiresAt };
    }
    if (data?.status === "pending" && typeof data.attemptId === "string" && checkoutAttemptIdPattern.test(data.attemptId) &&
      typeof data.checkoutRecoveryKey === "string" && checkoutRecoveryKeyPattern.test(data.checkoutRecoveryKey) && isCheckoutItems(data.items)) {
      return { status: "pending", attemptId: data.attemptId, checkoutRecoveryKey: data.checkoutRecoveryKey, items: data.items };
    }
  } catch {
    // Keep a damaged shared record from releasing an unconfirmed checkout.
  }
  return { status: "unreadable" };
}

function activeCheckoutRecovery(shared: StoredSharedRecovery | null, sessionValue: string | null): CheckoutRecovery | null {
  const session = sessionValue === null ? null : readSessionRecovery(sessionValue);
  if (shared?.status === "pending") {
    if (session?.status === "pending" && session.attempt.checkoutAttemptId === shared.attemptId) return session;
    if (session?.status === "confirmed" && session.attemptId === shared.attemptId) return session;
    return { status: "resume", reference: shared };
  }
  if (shared?.status === "confirmed") {
    if (session?.status === "confirmed" && session.order.orderNumber === shared.orderNumber) return session;
    return {
      status: "confirmed",
      order: { orderNumber: shared.orderNumber, redirectTo: `/pedido/${shared.orderNumber}`, externalRedirect: false, paymentPending: false }
    };
  }
  if (shared) return shared;
  // A parallel tab may retain a session copy after the shared attempt has cleared.
  if (session?.status === "pending" && session.shared) return null;
  if (session?.status === "confirmed" && session.attemptId) return null;
  return session;
}

export function getServerCheckoutRecovery() {
  return serverSnapshot;
}

// Scope all storage, cross-tab notifications and in-memory state together. Ordinary
// checkout keeps the original keys, including recovery for older in-flight orders.
function createRecoveryStore(scope: string) {
  const sessionRecoveryKey = "rosagiro:checkout-recovery:v1" + scope;
  const sharedRecoveryKey = "rosagiro:checkout-recovery:v2" + scope;
  const guard = backupGuardKey + scope;
  const listeners = new Set<() => void>();
  let lastSessionValue: string | null = null;
  let lastSharedValue: string | null = null;
  let lastSharedRecovery: StoredSharedRecovery | null = null;
  let lastReceiptExpired = false;
  let lastSnapshot: RecoverySnapshot = emptySnapshot;
  let backupValue: CheckoutBackup | null = null;
  let cleaningExpired = false;
  let backupLoaded = typeof window === "undefined";
  let revision = 0;
  let notifications: BroadcastChannel | undefined;

  function sharedValueNow() {
    const primary = window.localStorage.getItem(sharedRecoveryKey);
    if (primary !== null && backupValue && primary !== backupValue.replaces) return "conflicting records";
    return backupValue?.raw ?? primary;
  }

  function loadBackup(value: CheckoutBackup | null) {
    revision++;
    backupValue = value;
    backupLoaded = true;
    for (const listener of listeners) listener();
  }

  async function refreshBackup() {
    const readRevision = ++revision;
    const reference = await readBackup(scope).catch(() => {
      try {
        if (!window.localStorage.getItem(guard)) return backupValue;
      } catch { /* A previous attempt may be inaccessible. */ }
      return { raw: "unreadable", replaces: null };
    });
    if (readRevision === revision) loadBackup(reference);
  }

  let memorySessionValue: string | null | undefined;

  // Read the current shared record under the checkout lock. Never replay a full
  // payment payload when its original payment mode cannot be determined.
  function checkoutRecoveryRequest(checkoutAttemptId: string) {
    try {
      const raw = sharedValueNow();
      const shared = raw === null ? null : readSharedRecovery(raw);
      if (shared?.status === "pending" && shared.attemptId === checkoutAttemptId) {
        return { checkoutAttemptId, checkoutRecoveryKey: shared.checkoutRecoveryKey };
      }
    } catch { /* Do not fall back to creation when storage is unavailable. */ }
    return null;
  }

  function getCheckoutRecovery(): RecoverySnapshot {
    if (!backupLoaded) return serverSnapshot;
    let sharedValue = lastSharedValue;
    let sessionValue = lastSessionValue;
    let sharedAvailable = true;
    let sessionAvailable = true;
    try {
      sharedValue = sharedValueNow();
    } catch {
      sharedAvailable = false;
    }
    try {
      sessionValue = memorySessionValue === undefined ? window.sessionStorage.getItem(sessionRecoveryKey) : memorySessionValue;
      sessionAvailable = memorySessionValue === undefined;
    } catch {
      sessionAvailable = false;
    }
    const persisted = (sharedValue !== null && sharedAvailable) || sessionAvailable;
    const sharedChanged = sharedValue !== lastSharedValue;
    if (sharedChanged) {
      lastSharedValue = sharedValue;
      lastSharedRecovery = sharedValue === null ? null : readSharedRecovery(sharedValue);
    }
    const expired = lastSharedRecovery?.status === "confirmed" && lastSharedRecovery.expiresAt <= Date.now();
    if (sharedChanged || expired !== lastReceiptExpired || sessionValue !== lastSessionValue || persisted !== lastSnapshot.persisted) {
      lastReceiptExpired = expired;
      lastSessionValue = sessionValue;
      lastSnapshot = { ...(persisted ? emptySnapshot : storageUnavailable), recovery: activeCheckoutRecovery(expired ? null : lastSharedRecovery, sessionValue) };
    }
    return lastSnapshot;
  }

  function subscribeCheckoutRecovery(listener: () => void) {
    let expiryTimer: ReturnType<typeof setTimeout> | undefined;
    listeners.add(syncSharedRecovery);
    function syncSharedRecovery() {
      clearTimeout(expiryTimer);
      if (!backupLoaded) return;
      try {
        const raw = sharedValueNow();
        const shared = raw === null ? null : readSharedRecovery(raw);
        if (shared?.status === "confirmed") {
          const remaining = shared.expiresAt - Date.now();
          if (remaining > 0) expiryTimer = setTimeout(syncSharedRecovery, Math.min(remaining, sharedReceiptLifetimeMs));
          else if (!cleaningExpired) {
            cleaningExpired = true;
            void withCheckoutRecoveryLock(async write => {
              if (sharedValueNow() === raw) await clearCheckoutRecovery(write);
            }).catch(() => { /* Also checked before the next order. */ }).finally(() => { cleaningExpired = false; });
          }
        }
      } catch { /* Shared storage is unavailable. */ }
      discardFinishedSession();
      listener();
    }
    function storageChanged(event: StorageEvent) {
      if (event.key === sharedRecoveryKey || event.key === guard || event.key === null) void refreshBackup();
    }
    try {
      notifications ??= new BroadcastChannel(sharedRecoveryKey);
      notifications.addEventListener("message", refreshBackup);
    } catch { /* Opening, focusing or submitting also checks the backup. */ }
    window.addEventListener("storage", storageChanged);
    window.addEventListener("pageshow", refreshBackup);
    window.addEventListener("focus", refreshBackup);
    void refreshBackup();
    return () => {
      clearTimeout(expiryTimer);
      listeners.delete(syncSharedRecovery);
      if (!listeners.size) {
        notifications?.close();
        notifications = undefined;
      }
      window.removeEventListener("storage", storageChanged);
      window.removeEventListener("pageshow", refreshBackup);
      window.removeEventListener("focus", refreshBackup);
    };
  }

  function discardFinishedSession() {
    try {
      const sessionValue = memorySessionValue === undefined ? window.sessionStorage.getItem(sessionRecoveryKey) : memorySessionValue;
      if (!sessionValue) return;
      const session = readSessionRecovery(sessionValue);
      if (session.status !== "pending" || !session.shared) return;
      const sharedValue = sharedValueNow();
      const shared = sharedValue === null ? null : readSharedRecovery(sharedValue);
      if (shared?.status !== "unreadable" && (shared?.status !== "pending" || shared.attemptId !== session.attempt.checkoutAttemptId)) {
        saveCheckoutRecovery(null);
      }
    } catch {
      // Leave the per-tab copy alone if shared storage cannot be read.
    }
  }

  function saveCheckoutRecovery(recovery: SessionRecovery | null) {
    const raw = recovery === null ? null : JSON.stringify(recovery);
    try {
      if (raw === null) window.sessionStorage.removeItem(sessionRecoveryKey);
      else window.sessionStorage.setItem(sessionRecoveryKey, raw);
      memorySessionValue = undefined;
    } catch {
      memorySessionValue = raw;
      if (recovery?.status !== "pending") {
        try { window.sessionStorage.removeItem(sessionRecoveryKey); } catch { /* Storage is unavailable. */ }
      }
    }
    for (const listener of listeners) listener();
  }

  async function saveSharedCheckoutRecovery(write: CheckoutWriter, recovery: SharedRecovery | null) {
    if (!await write(recovery === null ? null : JSON.stringify(recovery))) return false;
    for (const listener of listeners) listener();
    try { notifications?.postMessage("changed"); } catch { /* Refresh also runs on focus. */ }
    return true;
  }

  async function clearCheckoutRecovery(write: CheckoutWriter) {
    return saveSharedCheckoutRecovery(write, null);
  }

  async function confirmCheckoutRecovery(write: CheckoutWriter, order: ConfirmedOrder, attemptId?: string) {
    // Keep the payment URL in the owning tab and only the protected order number in shared storage.
    const receipt = { status: "confirmed", orderNumber: order.orderNumber, expiresAt: Date.now() + sharedReceiptLifetimeMs } as const;
    // If saving fails, the previous pending record still protects this order.
    await saveSharedCheckoutRecovery(write, receipt).catch(() => false);
    saveCheckoutRecovery({ status: "confirmed", order, attemptId });
  }

  async function startSharedCheckoutAttempt(write: CheckoutWriter, payload: CheckoutPayload): Promise<PendingSessionRecovery | null> {
    const raw = sharedValueNow();
    if (raw !== null) {
      const stored = readSharedRecovery(raw);
      if (stored.status !== "confirmed" || stored.expiresAt > Date.now() || !await clearCheckoutRecovery(write)) return null;
    }
    const checkoutRecoveryKey = bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(checkoutRecoveryKey));
    const attemptId = checkoutAttemptIdFromDigest(new Uint8Array(digest));
    const reference: SharedPending = {
      status: "pending", attemptId, checkoutRecoveryKey,
      items: payload.items.map(({ slug, quantity }) => ({ slug, quantity }))
    };
    if (!await saveSharedCheckoutRecovery(write, reference)) return null;
    const recovery = { status: "pending", attempt: { ...payload, checkoutAttemptId: attemptId }, shared: true } as const;
    saveCheckoutRecovery(recovery);
    return recovery;
  }

  async function withCheckoutRecoveryLock(action: (write: CheckoutWriter) => Promise<void>, allowLegacyReplay = false) {
    const run = (native: boolean) => coordinateCheckout(sharedRecoveryKey, native, loadBackup, action, scope);
    let entered = false;
    try {
      if (navigator.locks) {
        await navigator.locks.request(sharedRecoveryKey, () => {
          entered = true;
          return run(true);
        });
        return;
      }
    } catch (error) {
      // A blocked API may exist but reject requests. Never replay a callback that started.
      if (entered) throw error;
    }
    if (allowLegacyReplay) {
      // Old per-tab attempts already have a server idempotency key.
      await action(async () => false);
    } else {
      await run(false);
    }
  }

  return {
    getCheckoutRecovery, subscribeCheckoutRecovery, saveCheckoutRecovery, clearCheckoutRecovery,
    confirmCheckoutRecovery, startSharedCheckoutAttempt, withCheckoutRecoveryLock, checkoutRecoveryRequest
  };
}

export const cartRecoveryStore = createRecoveryStore("");
export const {
  getCheckoutRecovery, subscribeCheckoutRecovery, saveCheckoutRecovery, clearCheckoutRecovery,
  confirmCheckoutRecovery, startSharedCheckoutAttempt, withCheckoutRecoveryLock, checkoutRecoveryRequest
} = cartRecoveryStore;

export async function proposalRecoveryStore(token: string) {
  if (!token) throw new Error("Missing proposal");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return createRecoveryStore(":proposal:" + bytesToHex(new Uint8Array(digest)));
}

export async function submitCheckoutAttempt(
  attempt: (CheckoutAttempt & { proposalToken?: string }) | { checkoutAttemptId: string; checkoutRecoveryKey: string }, timeoutMs = 20_000
): Promise<CheckoutResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch("/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(attempt),
      signal: controller.signal,
      redirect: "error"
    });
    const data = asRecord(await response.json());
    const message = typeof data?.error === "string" && data.error.trim() ? data.error : undefined;
    if (response.status === 409 && message) return { status: "conflict" };

    if (response.ok && data?.orderCreated === true) {
      const order = readConfirmedOrder(data);
      if (order && order.paymentPending === (response.status === 202)) {
        // This hint belongs to the current response, never to a persisted receipt.
        const firstHandoff = response.status === 200 && order.externalRedirect && data.firstHandoff === true &&
          data.paymentProvider === "MERCADO_PAGO" && "paymentMethod" in attempt && attempt.paymentMethod !== "SIMULATED";
        return {
          status: "confirmed", order, message: order.paymentPending ? message : undefined,
          ...(firstHandoff ? { firstHandoff: true as const } : {})
        };
      }
    }
    const rejectionStatus = (response.status >= 400 && response.status < 500) || response.status === 503;
    if (data?.orderCreated === false && message && rejectionStatus) {
      return { status: "rejected", message };
    }
    return { status: "unknown" };
  } catch {
    return { status: "unknown" };
  } finally {
    clearTimeout(timeout);
  }
}

export function cartAfterCheckout<T extends CheckoutPayload["items"][number]>(cart: T[], ordered: CheckoutPayload["items"]) {
  const quantities = new Map(ordered.map((line) => [line.slug, line.quantity]));
  return cart.filter((line) => quantities.get(line.slug) !== line.quantity);
}
