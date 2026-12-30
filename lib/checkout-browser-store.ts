// A readwrite transaction serializes tabs, including browsers without Web Locks.
// Only the small shared reference may be stored here. Never store the form or payment URL.
const storeName = "checkout";
const leaseMs = 30_000; // Longer than the order request timeout. Expiry never clears a pending order.
type Owner = { id: string; until: number };
// A receipt can supersede a local pending reference if only the recovering tab
// lost write access. Never shadow an unrelated attempt.
export type CheckoutBackup = { raw: string; replaces: string | null };
type Update<T> = (store: IDBObjectStore, reference: CheckoutBackup | null, owner?: Owner) => T;

// One small flag, with no order data. If the database later goes offline,
// a working Web Lock alone must not allow another attempt over a hidden one.
export const backupGuardKey = "rosagiro:order-guard";

function markBackup(backupGuardKey: string) {
  try {
    if (!localStorage.getItem(backupGuardKey)) localStorage.setItem(backupGuardKey, "1");
    return localStorage.getItem(backupGuardKey) === "1";
  } catch { return false; }
}

function unmarkBackup(backupGuardKey: string) {
  try { localStorage.removeItem(backupGuardKey); } catch { /* Retry when storage is available. */ }
}

// The two degraded modes do not share a lock with each other. Each already
// serializes its own tabs, so each can publish intent in a separate slot.
// Publish before checking the opposite slot and recheck before every write.
// A crashed tab's intent expires. It never expires the order reference.
function reserveLane(nativeOnly: boolean, scope: string) {
  const nativeSlot = "rosagiro:order-native-until" + scope;
  const databaseSlot = "rosagiro:order-db-until" + scope;
  const slot = nativeOnly ? nativeSlot : databaseSlot;
  const other = nativeOnly ? databaseSlot : nativeSlot;
  const until = Date.now() + leaseMs;
  const token = String(until);
  function release() {
    try {
      if (localStorage.getItem(slot) === token) localStorage.removeItem(slot);
    } catch { /* The short lease expires independently. */ }
  }
  function check() {
    const now = Date.now();
    if (now >= until || localStorage.getItem(slot) !== token || Number(localStorage.getItem(other)) > now) {
      throw new CheckoutInProgress();
    }
  }
  if (Number(localStorage.getItem(other)) > Date.now()) throw new CheckoutInProgress();
  localStorage.setItem(slot, token);
  try {
    check();
    return { check, release };
  } catch (error) {
    release();
    throw error;
  }
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("rosagiro-checkout", 1);
    const timer = setTimeout(() => finish(), 3000);
    let done = false;
    function finish(database?: IDBDatabase) {
      if (done) { database?.close(); return; }
      done = true;
      clearTimeout(timer);
      if (database) resolve(database);
      else reject(new Error("Checkout database unavailable"));
    }
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onerror = request.onblocked = () => finish();
    request.onsuccess = () => finish(request.result);
  });
}

function transaction<T>(db: IDBDatabase, scope: string, mode: IDBTransactionMode, update: Update<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    const reference = store.get("reference" + scope);
    const owner = store.get("owner" + scope);
    let value: T;
    const timer = setTimeout(() => {
      try { tx.abort(); } catch { /* The commit may already have completed. */ }
      reject(new Error("Checkout storage timed out"));
    }, 3000);
    owner.onsuccess = () => {
      try {
        const ref = reference.result;
        if (ref !== undefined && (typeof ref?.raw !== "string" ||
          (ref.replaces !== null && typeof ref.replaces !== "string"))) throw new Error();
        value = update(store, reference.result ?? null, owner.result);
      } catch {
        tx.abort();
      }
    };
    tx.oncomplete = () => { clearTimeout(timer); resolve(value); };
    tx.onabort = () => { clearTimeout(timer); reject(new Error("Checkout storage transaction aborted")); };
  });
}

export async function readBackup(scope = "") {
  const db = await openDatabase();
  try { return await transaction(db, scope, "readonly", (_, reference) => reference); }
  finally { db.close(); }
}

export type CheckoutWriter = (raw: string | null) => Promise<boolean>;

export class CheckoutInProgress extends Error {}

export async function coordinateCheckout(
  key: string,
  nativeLock: boolean,
  load: (reference: CheckoutBackup | null) => void,
  run: (write: CheckoutWriter) => Promise<void>,
  scope = ""
) {
  const referenceKey = "reference" + scope;
  const ownerKey = "owner" + scope;
  const guard = backupGuardKey + scope;
  function writeLocal(raw: string | null) {
    try {
      if (raw === null) localStorage.removeItem(key);
      else localStorage.setItem(key, raw);
      return localStorage.getItem(key) === raw;
    } catch { return false; }
  }

  const db = await openDatabase().catch(() => null);
  if (!db) {
    // Browsers that disable IndexedDB can still use the original Web Locks + localStorage path.
    if (!nativeLock || localStorage.getItem(guard)) throw new Error("No shared checkout lock");
    const lane = reserveLane(true, scope);
    try {
      let previous = localStorage.getItem(key);
      await run(async raw => {
        lane.check();
        if (localStorage.getItem(guard) || localStorage.getItem(key) !== previous || !writeLocal(raw)) return false;
        previous = raw;
        return true;
      });
    } finally { lane.release(); }
    return;
  }

  const id = Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
  try {
    const claim = await transaction(db, scope, "readwrite", (store, reference, owner) => {
      const now = Date.now();
      if (owner && owner.until > now && owner.until <= now + leaseMs) return { reference, busy: true };
      store.put({ id, until: now + leaseMs }, ownerKey);
      return { reference, busy: false };
    });
    load(claim.reference);
    if (claim.busy) throw new CheckoutInProgress();
    let lane: ReturnType<typeof reserveLane> | undefined;
    try {
      if (!nativeLock) lane = reserveLane(false, scope);
      // Keep the lease, not the database transaction, across the network request.
      const initial = localStorage.getItem(key);
      if (initial !== null && claim.reference && claim.reference.replaces !== initial) throw new Error("Conflicting recovery records");
      let previous = initial;
      let backup = claim.reference;
      await run(async raw => {
        const saved = await transaction(db, scope, "readwrite", (store, reference, owner) => {
          lane?.check();
          if (owner?.id !== id || reference?.raw !== backup?.raw ||
            reference?.replaces !== backup?.replaces || localStorage.getItem(key) !== previous) return false;
          if (raw === null) {
            if (previous !== null && !writeLocal(null)) return false;
            store.delete(referenceKey);
            backup = previous = null;
          } else if (!backup && writeLocal(raw)) {
            previous = raw;
          } else {
            if (localStorage.getItem(key) !== previous || !markBackup(guard)) return false;
            backup = { raw, replaces: previous };
            store.put(backup, referenceKey);
          }
          store.put({ id, until: Date.now() + leaseMs }, ownerKey);
          return true;
        });
        if (saved) load(backup);
        return saved;
      });
    } finally {
      lane?.release();
      // A stale tab must not release another tab's lease or overwrite its receipt.
      await transaction(db, scope, "readwrite", (store, reference, owner) => {
        if (owner?.id !== id) return;
        // Forget the flag only after the prior write committed, still serialized
        // with new owners. A suspended tab must never clear a newer backup's flag.
        if (!reference) unmarkBackup(guard);
        store.delete(ownerKey);
      }).catch(() => { /* A terminated tab's lease expires automatically. */ });
    }
  } finally { db.close(); }
}
