import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mock, test } from "node:test";

// Run the diagnostic query against a minimal in-memory archive without payloads.
const db = new DatabaseSync(":memory:");
db.exec(`
  CREATE TABLE "PaymentWebhookEvent" (
    id TEXT PRIMARY KEY, provider TEXT DEFAULT 'MERCADO_PAGO', "dedupeKey" TEXT,
    "providerEventId" TEXT, "requestId" TEXT, "dataId" TEXT, "eventType" TEXT,
    action TEXT, "signatureValid" INTEGER, "processedAt" INTEGER, "createdAt" INTEGER
  );
  CREATE TABLE "MercadoPagoNoticeCheck" ("paymentId" TEXT PRIMARY KEY, outcome TEXT, "checkedAt" INTEGER);
`);
const count = async () => 0;
mock.module(new URL("./db.ts", import.meta.url).href, { exports: { prisma: {
  payment: { count, findMany: async () => [] },
  paymentWebhookEvent: { count },
  $queryRaw: async (sql: TemplateStringsArray, cutoff: Date) =>
    db.prepare(sql.join("?")).all(cutoff.getTime())
} } });
mock.module(new URL("./store-profile.ts", import.meta.url).href, { exports: {
  getStoreProfile: async () => ({}), configuredMercadoPagoInstallments: () => 1
} });
const { getPaymentDiagnosticSnapshot } = await import("./payment-diagnostics");

test("signed payment retries group before LIMIT without hiding pending or unsigned events", async () => {
  const now = Date.now();
  const old = now - 900_000;
  const add = db.prepare(`INSERT INTO "PaymentWebhookEvent"
    (id, "dedupeKey", "dataId", "eventType", "signatureValid", "processedAt", "createdAt")
    VALUES (?, ?, ?, ?, ?, ?, ?)`);
  const check = db.prepare('INSERT INTO "MercadoPagoNoticeCheck" VALUES (?, ?, ?)');
  for (const outcome of ["EXTERNAL", "RESOLVED", "CARD_VALIDATION"]) {
    add.run(outcome, outcome, outcome, "payment", 1, null, old);
    check.run(outcome, outcome, old + 1);
  }
  add.run("a", "mp-ipn:payment:1", "1", "payment", 0, null, old);
  add.run("b", "mp-rejected:1", "1", "payment", 0, null, old);
  add.run("c", "legacy", "1", "payment", 0, null, old);
  add.run("d", "d", "1", "merchant_order", 1, now, old);
  for (let i = 0; i < 16; i++) {
    add.run(String(i), String(i), "1", "payment", 1, i === 15 ? now : null, old + i);
  }
  const snapshot = await getPaymentDiagnosticSnapshot();
  const rows = snapshot.recentWebhookEvents;
  assert.equal(rows.length, 8);
  assert.equal(rows[0].eventCount, 16);
  assert.equal(rows[0].id, "15");
  assert.equal(rows[0].kind, "pending");
  assert.equal(snapshot.counts.stalledWebhooks, 1);
  assert.deepEqual(rows.slice(1).map(row => row.kind).sort(),
    ["card_validation", "external", "historical", "legacy", "processed", "rejected", "resolved"]);

  add.run("e", "e", "EXTERNAL", "payment", 1, null, old + 20);
  add.run("f", "f", "RESOLVED", "payment", 1, null, now);
  add.run("g", "g", "CARD_VALIDATION", "payment", 1, null, old + 21);
  const reopened = await getPaymentDiagnosticSnapshot();
  assert.equal(reopened.counts.stalledWebhooks, 3);
  assert.ok(reopened.recentWebhookEvents.slice(0, 3).every(row => row.kind === "pending" && !row.outcome));
  for (let i = 0; i < 14; i++) add.run("new" + i, "new" + i, "new" + i, "payment", 1, now, now);
  const limited = await getPaymentDiagnosticSnapshot();
  assert.equal(limited.recentWebhookEvents.length, 12);
  assert.equal(limited.counts.stalledWebhooks, 3);
  db.close();
});
