import { rebuildAnalyticsPeriodAggregate } from "@/lib/admin-business-analytics";
import {
  analyticsEventDate,
  saoPauloDateKey,
  saoPauloDateTime,
  shiftDateKey
} from "@/lib/admin-analytics-core";
import { prisma } from "@/lib/db-client";
import { confirmedPaymentWhere } from "@/lib/order-fulfillment";
import { analyticsRetentionCutoff } from "@/lib/site-analytics-core";

type ProductRollup = {
  eventDate: Date;
  productKey: string;
  productId: string | null;
  productSlug: string;
  productName: string;
  brandName: string;
  categoryName: string;
  image: string;
  views: number;
  addToCartQuantity: number;
  orderedUnits: number;
  orderCount: number;
  paidUnits: number;
  paidOrderCount: number;
  paidRevenueCents: number;
};

function chunks<T>(rows: T[], size = 400) {
  const result: T[][] = [];
  for (let index = 0; index < rows.length; index += size) result.push(rows.slice(index, index + size));
  return result;
}

type VisitorDay = {
  eventDate: Date;
  visitorHash: string;
  pageViews: number;
  whatsappClicks: number;
  firstSeenAt: Date;
  lastSeenAt: Date;
};

export async function backfillAnalyticsVisitorDays() {
  // The event handlers already maintain both daily tables. Repair differences
  // set-wise, not with one transaction operation per visitor on every run.
  // Only missing rows leave PostgreSQL. Prisma supplies their usual IDs.
  const [days, sessions] = await Promise.all([
    prisma.$queryRaw<Array<{ total: number } & (VisitorDay | { eventDate: null })>>`
      WITH totals AS (
        SELECT "eventDate", "visitorHash", count(*) FILTER (WHERE view)::int AS "pageViews",
               count(*) FILTER (WHERE NOT view)::int AS "whatsappClicks",
               min("occurredAt") AS "firstSeenAt", max("occurredAt") AS "lastSeenAt"
        FROM (
          SELECT "eventDate", "visitorHash", "occurredAt", true AS view FROM "SitePageView"
          UNION ALL
          SELECT "eventDate", "visitorHash", "occurredAt", false AS view FROM "WhatsAppClickEvent"
        ) events
        GROUP BY "eventDate", "visitorHash"
      ), repairs AS (
        UPDATE "AnalyticsVisitorDay" d
        SET "pageViews" = t."pageViews", "whatsappClicks" = t."whatsappClicks",
            "firstSeenAt" = t."firstSeenAt", "lastSeenAt" = t."lastSeenAt",
            "updatedAt" = timezone('UTC', statement_timestamp())
        FROM totals t JOIN "AnalyticsVisitorDay" previous USING ("eventDate", "visitorHash")
        WHERE d.id = previous.id
          -- Do not overwrite an increment committed after the aggregation snapshot.
          AND d.xmin = previous.xmin
          AND (d."pageViews", d."whatsappClicks", d."firstSeenAt", d."lastSeenAt")
             IS DISTINCT FROM (t."pageViews", t."whatsappClicks", t."firstSeenAt", t."lastSeenAt")
      ), missing AS (
        SELECT t.* FROM totals t
        WHERE NOT EXISTS (SELECT 1 FROM "AnalyticsVisitorDay" d
          WHERE d."eventDate" = t."eventDate" AND d."visitorHash" = t."visitorHash")
      )
      SELECT count.total, m.* FROM (SELECT count(*)::int AS total FROM totals) count
      LEFT JOIN missing m ON true
    `,
    prisma.$queryRaw<Array<Pick<VisitorDay, "eventDate" | "visitorHash" | "firstSeenAt"> & { sessionHash: string }>>`
      SELECT DISTINCT ON (c."eventDate", c."sessionHash")
        c."eventDate", c."visitorHash", c."sessionHash", c."occurredAt" AS "firstSeenAt"
      FROM "WhatsAppClickEvent" c
      WHERE NOT EXISTS (SELECT 1 FROM "WhatsAppSessionDay" s
        WHERE s."eventDate" = c."eventDate" AND s."sessionHash" = c."sessionHash")
      ORDER BY c."eventDate", c."sessionHash", c."occurredAt", c."visitorHash"
    `
  ]);
  const missing: VisitorDay[] = [];
  for (const row of days) {
    if (!row.eventDate) continue;
    const { eventDate, visitorHash, pageViews, whatsappClicks, firstSeenAt, lastSeenAt } = row;
    missing.push({ eventDate, visitorHash, pageViews, whatsappClicks, firstSeenAt, lastSeenAt });
  }
  for (const data of chunks(missing)) {
    await prisma.analyticsVisitorDay.createMany({ data, skipDuplicates: true });
  }
  for (const data of chunks(sessions)) {
    await prisma.whatsAppSessionDay.createMany({ data, skipDuplicates: true });
  }
  return days[0].total;
}

function productRollupRow(seed: {
  eventDate: Date;
  productKey: string;
  productId: string | null;
  productSlug: string;
  productName: string;
  brandName: string;
  categoryName: string;
  image: string;
}) {
  return {
    ...seed,
    views: 0,
    addToCartQuantity: 0,
    orderedUnits: 0,
    orderCount: 0,
    paidUnits: 0,
    paidOrderCount: 0,
    paidRevenueCents: 0
  } satisfies ProductRollup;
}

export async function rebuildProductDailyMetrics(from?: Date) {
  const eventDateFilter = from ? { gte: analyticsEventDate(saoPauloDateKey(from)) } : undefined;
  const dateTimeFilter = from ? { gte: from } : undefined;
  const [events, orders, payments] = await Promise.all([
    prisma.productAnalyticsEvent.findMany({
      where: eventDateFilter ? { eventDate: eventDateFilter } : undefined,
      select: {
        eventDate: true,
        eventType: true,
        quantity: true,
        productId: true,
        productSlug: true,
        product: {
          select: {
            name: true,
            image: true,
            brand: { select: { name: true } },
            category: { select: { label: true } }
          }
        }
      }
    }),
    prisma.order.findMany({
      where: {
        status: { not: "CANCELED" },
        ...(dateTimeFilter ? { createdAt: dateTimeFilter } : {})
      },
      select: {
        createdAt: true,
        items: {
          select: {
            productId: true,
            productSlug: true,
            productName: true,
            productBrand: true,
            productImage: true,
            quantity: true,
            product: { select: { category: { select: { label: true } } } }
          }
        }
      }
    }),
    prisma.payment.findMany({
      where: { ...confirmedPaymentWhere, paidAt: dateTimeFilter || { not: null } },
      select: {
        paidAt: true,
        order: {
          select: {
            items: {
              select: {
                productId: true,
                productSlug: true,
                productName: true,
                productBrand: true,
                productImage: true,
                quantity: true,
                lineTotalCents: true,
                product: { select: { category: { select: { label: true } } } }
              }
            }
          }
        }
      }
    })
  ]);

  const metrics = new Map<string, ProductRollup>();
  const getRow = (seed: Parameters<typeof productRollupRow>[0]) => {
    const mapKey = `${seed.eventDate.toISOString().slice(0, 10)}:${seed.productKey}`;
    const existing = metrics.get(mapKey);
    if (existing) return existing;
    const next = productRollupRow(seed);
    metrics.set(mapKey, next);
    return next;
  };

  for (const event of events) {
    const row = getRow({
      eventDate: event.eventDate,
      productKey: event.productId,
      productId: event.productId,
      productSlug: event.productSlug,
      productName: event.product.name,
      brandName: event.product.brand.name,
      categoryName: event.product.category.label,
      image: event.product.image
    });
    if (event.eventType === "PRODUCT_VIEW") row.views += event.quantity;
    if (event.eventType === "ADD_TO_CART") row.addToCartQuantity += event.quantity;
  }

  for (const order of orders) {
    const eventDate = analyticsEventDate(saoPauloDateKey(order.createdAt));
    const seen = new Set<string>();
    for (const item of order.items) {
      const productKey = item.productId || `slug:${item.productSlug}`;
      const row = getRow({
        eventDate,
        productKey,
        productId: item.productId,
        productSlug: item.productSlug,
        productName: item.productName,
        brandName: item.productBrand,
        categoryName: item.product?.category.label || "Sem categoria",
        image: item.productImage
      });
      row.orderedUnits += item.quantity;
      if (!seen.has(productKey)) {
        row.orderCount += 1;
        seen.add(productKey);
      }
    }
  }

  for (const payment of payments) {
    if (!payment.paidAt) continue;
    const eventDate = analyticsEventDate(saoPauloDateKey(payment.paidAt));
    const seen = new Set<string>();
    for (const item of payment.order.items) {
      const productKey = item.productId || `slug:${item.productSlug}`;
      const row = getRow({
        eventDate,
        productKey,
        productId: item.productId,
        productSlug: item.productSlug,
        productName: item.productName,
        brandName: item.productBrand,
        categoryName: item.product?.category.label || "Sem categoria",
        image: item.productImage
      });
      row.paidUnits += item.quantity;
      row.paidRevenueCents += item.lineTotalCents;
      if (!seen.has(productKey)) {
        row.paidOrderCount += 1;
        seen.add(productKey);
      }
    }
  }

  const operations = [
    prisma.productDailyMetric.deleteMany(from ? { where: { eventDate: { gte: analyticsEventDate(saoPauloDateKey(from)) } } } : undefined),
    ...chunks(Array.from(metrics.values())).map((batch) => prisma.productDailyMetric.createMany({ data: batch }))
  ];
  await prisma.$transaction(operations);
  return metrics.size;
}

function weekStartKey(key: string) {
  const weekday = new Date(`${key}T00:00:00.000Z`).getUTCDay();
  return shiftDateKey(key, -((weekday + 6) % 7));
}

function monthStartKey(key: string) {
  return `${key.slice(0, 7)}-01`;
}

function nextMonthStartKey(key: string) {
  const year = Number(key.slice(0, 4));
  const month = Number(key.slice(5, 7));
  return new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
}

function yearStartKey(key: string) {
  return `${key.slice(0, 4)}-01-01`;
}

export async function rebuildAnalyticsPeriodAggregates(now = new Date(), from?: Date) {
  const todayKey = saoPauloDateKey(now);
  const earliestRows = await Promise.all([
    prisma.analyticsVisitorDay.findFirst({ orderBy: { eventDate: "asc" }, select: { eventDate: true } }),
    prisma.order.findFirst({ orderBy: { createdAt: "asc" }, select: { createdAt: true } }),
    prisma.payment.findFirst({ where: confirmedPaymentWhere, orderBy: { paidAt: "asc" }, select: { paidAt: true } }),
    prisma.whatsAppLead.findFirst({ orderBy: { qualifiedAt: "asc" }, select: { qualifiedAt: true } })
  ]);
  const earliestKey = earliestRows
    .map((row) => row && ("eventDate" in row ? row.eventDate : "createdAt" in row ? row.createdAt : "paidAt" in row ? row.paidAt : row.qualifiedAt))
    .filter((date): date is Date => Boolean(date))
    .map((date) => saoPauloDateKey(date))
    .sort()[0] || todayKey;

  const requestedKey = from ? saoPauloDateKey(from) : earliestKey;
  const rebuildStartKey = requestedKey > earliestKey ? requestedKey : earliestKey;
  const dayKeys: string[] = [];
  for (let key = rebuildStartKey; key <= todayKey; key = shiftDateKey(key, 1)) dayKeys.push(key);
  for (const key of dayKeys) {
    const start = saoPauloDateTime(key);
    const fullEnd = saoPauloDateTime(shiftDateKey(key, 1));
    await rebuildAnalyticsPeriodAggregate("DAY", start, key === todayKey ? now : fullEnd);
  }

  const weekKeys = Array.from(new Set(dayKeys.map(weekStartKey)));
  for (const key of weekKeys) {
    const start = saoPauloDateTime(key);
    const fullEnd = saoPauloDateTime(shiftDateKey(key, 7));
    await rebuildAnalyticsPeriodAggregate("WEEK", start, fullEnd > now ? now : fullEnd);
  }

  const monthKeys = Array.from(new Set(dayKeys.map(monthStartKey)));
  for (const key of monthKeys) {
    const start = saoPauloDateTime(key);
    const fullEnd = saoPauloDateTime(nextMonthStartKey(key));
    await rebuildAnalyticsPeriodAggregate("MONTH", start, fullEnd > now ? now : fullEnd);
  }

  const yearKeys = Array.from(new Set(dayKeys.map(yearStartKey)));
  for (const key of yearKeys) {
    const start = saoPauloDateTime(key);
    const fullEnd = saoPauloDateTime(`${Number(key.slice(0, 4)) + 1}-01-01`);
    await rebuildAnalyticsPeriodAggregate("YEAR", start, fullEnd > now ? now : fullEnd);
  }

  return { days: dayKeys.length, weeks: weekKeys.length, months: monthKeys.length, years: yearKeys.length };
}

export async function runAnalyticsRollup(options: { fullProductBackfill?: boolean; now?: Date } = {}) {
  const now = options.now || new Date();
  const visitorDays = await backfillAnalyticsVisitorDays();
  const productMetrics = await rebuildProductDailyMetrics(options.fullProductBackfill ? undefined : analyticsRetentionCutoff(now));
  const periods = await rebuildAnalyticsPeriodAggregates(
    now,
    options.fullProductBackfill ? undefined : analyticsRetentionCutoff(now)
  );
  return { visitorDays, productMetrics, periods };
}
