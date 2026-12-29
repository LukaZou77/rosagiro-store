import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { simulatedPaymentConfirmedStatus } from "@/lib/payments";
import test from "node:test";

const databaseUrl = process.env.RG_ANALYTICS_POSTGRES_TEST_URL;

test("daily reconciliation, totals and ranking snapshots agree without rewriting unchanged visitors", {
  skip: !databaseUrl && "Only run on the isolated loopback checkout test database"
}, async (context) => {
  const url = new URL(databaseUrl!);
  assert.deepEqual([url.protocol, url.hostname, url.port, url.username, url.pathname, url.search, url.hash],
    ["postgresql:", "127.0.0.1", "55480", "rg_checkout_test", "/rg_checkout_test", "", ""]);
  process.env.DATABASE_URL = databaseUrl;
  const { prisma } = await import("@/lib/db-client");
  const rollback = new Error("roll back the synthetic events");
  const visitorHash = randomUUID();
  const eventDate = new Date("2040-01-02T00:00:00Z");
  const occurredAt = new Date("2040-01-02T03:00:00Z");
  const end = new Date("2040-01-02T05:00:00Z");
  try {
    await assert.rejects(prisma.$transaction(async (tx) => {
      const [identity] = await tx.$queryRaw`SELECT current_database() AS db, current_user AS role` as { db: string; role: string }[];
      assert.deepEqual(identity, { db: "rg_checkout_test", role: "rg_checkout_test" });
      context.mock.module("@/lib/db-client", { exports: { prisma: tx } });
      const { backfillAnalyticsVisitorDays } = await import("@/lib/analytics-rollup");
      const { rebuildAnalyticsPeriodAggregate, getAdminBusinessAnalytics } = await import("@/lib/admin-business-analytics");
      const event = { visitorHash, eventDate, occurredAt, sessionHash: randomUUID(), path: "/test" };
      await tx.sitePageView.create({ data: { ...event, eventId: randomUUID(), deviceType: "mobile" } });
      await tx.whatsAppClickEvent.createMany({ data: [1, 2].map((n) => ({
        ...event, eventId: randomUUID(), linkKind: "test", occurredAt: new Date(+occurredAt + n)
      })) });
      await backfillAnalyticsVisitorDays();
      const where = { eventDate_visitorHash: { eventDate, visitorHash } };
      const first = await tx.analyticsVisitorDay.findUniqueOrThrow({ where });
      assert.equal(first.pageViews, 1);
      assert.equal(first.whatsappClicks, 2);
      assert.equal(+first.lastSeenAt, +occurredAt + 2);
      await backfillAnalyticsVisitorDays();
      assert.deepEqual(await tx.analyticsVisitorDay.findUnique({ where }), first);
      assert.equal(await tx.whatsAppSessionDay.count({ where: { visitorHash } }), 1);
      await tx.analyticsVisitorDay.update({ where, data: { pageViews: 99 } });
      await backfillAnalyticsVisitorDays();
      const repaired = await tx.analyticsVisitorDay.findUniqueOrThrow({ where });
      assert.equal(repaired.id, first.id);
      assert.equal(repaired.pageViews, 1);

      // All refunds are observed later than the window. Only the original payment
      // date determines the bucket. The transaction above rolls back every row.
      const { linkedSalesSql } = await import("@/lib/admin-sales");
      const checkedAt = new Date("2040-02-01T03:00:00Z");
      const verified = { checkedAt, verifiedAt: checkedAt, paidCents: 1000 };
      const samples = [
        { refund: { ...verified, state: "PROCESSING", refundedCents: 300, pendingCents: 200 }, net: 700 },
        { refund: { ...verified, state: "FULL", refundedCents: 1000 }, canceled: true, net: 0 },
        { refund: { ...verified, state: "DISPUTE", refundedCents: 200 }, net: 800 },
        { refund: { ...verified, state: "REVIEW", refundedCents: 100 }, net: 900 },
        { refund: { checkedAt, paidCents: 1000, state: "REVIEW" }, net: 1000 },
        { refund: { ...verified, state: "PARTIAL", refundedCents: 400 }, wrongId: true, net: 1000 },
        { refund: { ...verified, state: "PARTIAL", refundedCents: 400, paidCents: 900 }, net: 1000 },
        { refund: { ...verified, state: "PARTIAL", refundedCents: 400 }, totalCents: 900, net: 1000 },
        { simulated: true, net: null },
        { paidAt: null, net: null },
        { unpaid: true, net: null },
        { paidAt: end, net: null }
      ];
      const expected = new Map<string, number>();
      for (const [i, sample] of samples.entries()) {
        const providerPaymentId = String(894000000000 + i);
        const order = await tx.order.create({ data: {
          orderNumber: randomUUID(), status: sample.canceled ? "CANCELED" : "PAID",
          customerName: "Test", customerEmail: "test@example.invalid", customerPhone: "", customerCpf: "",
          cep: "", state: "SP", city: "", district: "", street: "", number: "",
          subtotalCents: 1000, discountCents: 0, shippingCents: 0, totalCents: sample.totalCents ?? 1000,
          payment: { create: {
            provider: "MERCADO_PAGO", method: "PIX", status: sample.unpaid ? "PENDING" : "PAID",
            paidAt: sample.paidAt === undefined ? occurredAt : sample.paidAt, amountCents: 1000,
            providerPaymentId, providerStatus: sample.simulated ? simulatedPaymentConfirmedStatus : "approved",
            refund: sample.refund ? { create: {
              ...sample.refund, providerPaymentId: sample.wrongId ? "894000009999" : providerPaymentId
            } } : undefined
          } }
        } });
        if (sample.net !== null) expected.set(order.id, sample.net);
        if (i < 2) {
          await tx.whatsAppLead.createMany({ data: [1, 2].map(() => ({
            dedupeKey: randomUUID(), contactName: "Test", whatsapp: "", whatsappDigits: "",
            orderId: order.id, qualifiedAt: occurredAt, occurredAt, createdByAdminEmail: "test@example.invalid"
          })) });
        }
      }
      const linked = await tx.$queryRaw<{ orderId: string; netCents: number }[]>(linkedSalesSql);
      assert.deepEqual(linked.filter(sale => expected.has(sale.orderId)).map(sale => sale.netCents).sort(), [0, 700]);
      const net = Array.from(expected.values()).reduce((sum, cents) => sum + cents, 0);
      const day = await rebuildAnalyticsPeriodAggregate("DAY", occurredAt, end);
      assert.deepEqual([day.paidOrders, day.paidRevenueCents], [expected.size, net]);
      const today = await getAdminBusinessAnalytics("today", "previous_period", end);
      assert.ok(today.available);
      assert.deepEqual([today.current.paidOrders, today.current.paidRevenueCents], [expected.size, net]);
      assert.equal(today.trend[0].paidRevenueCents, net);
      assert.equal(today.kpis.paidRevenueCents.current, net);
      assert.deepEqual([day.visitors, day.pageViews, day.whatsappSessions, day.whatsappClicks], [1, 1, 1, 2]);
      const product = {
        productKey: randomUUID(), productSlug: "test", brandName: "B", categoryName: "C", image: "test.jpg"
      };
      await tx.productDailyMetric.createMany({ data: [
        { ...product, productName: "Old", eventDate: new Date("2040-01-01T00:00:00Z"), views: 12 },
        { ...product, productName: "New", eventDate, views: 3 }
      ] });
      const metrics = await getAdminBusinessAnalytics("month", "previous_period", end);
      assert.ok(metrics.available);
      assert.equal(metrics.leaderboards.views[0].productName, "New");
      assert.equal(metrics.leaderboards.views[0].views, 15);
      throw rollback;
    }, { timeout: 15_000 }), error => error === rollback);
    assert.equal(await prisma.sitePageView.count({ where: { visitorHash } }), 0);
  } finally {
    await prisma.$disconnect();
  }
});
