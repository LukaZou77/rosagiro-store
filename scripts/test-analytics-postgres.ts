import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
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

      const day = await rebuildAnalyticsPeriodAggregate("DAY", occurredAt, end);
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
