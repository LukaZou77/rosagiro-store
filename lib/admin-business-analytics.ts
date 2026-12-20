import { trackCacheRefresh } from "@/lib/cache-refresh";
import { dashboardReads, finishDashboardReads } from "@/lib/dashboard-reads";
import {
  adminAnalyticsWindow,
  analyticsChange,
  analyticsEventDate,
  parseAdminAnalyticsComparison,
  parseAdminAnalyticsPeriod,
  saoPauloDateKey,
  shiftDateKey,
  type AdminAnalyticsBucket,
  type AdminAnalyticsComparison,
  type AdminAnalyticsPeriod
} from "@/lib/admin-analytics-core";
import { prisma } from "@/lib/db-client";
import { confirmedPaymentWhere } from "@/lib/order-fulfillment";
import { rankProductMetricRows } from "@/lib/admin-product-rankings";
import { unstable_cache } from "next/cache";

export const BUSINESS_METRIC_KEYS = [
  "visitors",
  "pageViews",
  "createdOrders",
  "paidOrders",
  "paidRevenueCents",
  "whatsappSessions",
  "qualifiedLeads"
] as const;

export type BusinessMetricKey = (typeof BUSINESS_METRIC_KEYS)[number];
export type ProductLeaderboardKey =
  | "views"
  | "addToCartQuantity"
  | "orderedUnits"
  | "orderCount"
  | "paidUnits"
  | "paidRevenueCents";

type WindowMetrics = {
  visitors: number;
  pageViews: number;
  createdOrders: number;
  canceledOrders: number;
  paidOrders: number;
  paidRevenueCents: number;
  whatsappClicks: number;
  whatsappSessions: number;
  qualifiedLeads: number;
  wonLeads: number;
};

type TrendAccumulator = WindowMetrics & { visitorHashes: Set<string>; whatsappSessionHashes: Set<string> };

const hourFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  hourCycle: "h23"
});

const monthLabelFormatter = new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: "UTC" });

function endDateKey(end: Date, start: Date) {
  return saoPauloDateKey(new Date(Math.max(start.getTime(), end.getTime() - 1)));
}

function emptyMetrics(): WindowMetrics {
  return {
    visitors: 0,
    pageViews: 0,
    createdOrders: 0,
    canceledOrders: 0,
    paidOrders: 0,
    paidRevenueCents: 0,
    whatsappClicks: 0,
    whatsappSessions: 0,
    qualifiedLeads: 0,
    wonLeads: 0
  };
}

function emptyTrendAccumulator(): TrendAccumulator {
  return { ...emptyMetrics(), visitorHashes: new Set<string>(), whatsappSessionHashes: new Set<string>() };
}

function hourKey(date: Date) {
  const parts = hourFormatter.formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value || "";
  return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}`;
}

function bucketKey(date: Date, bucket: AdminAnalyticsBucket) {
  if (bucket === "hour") return hourKey(date);
  const key = saoPauloDateKey(date);
  return bucket === "month" ? key.slice(0, 7) : key;
}

function eventDateBucket(date: Date, bucket: AdminAnalyticsBucket) {
  const key = date.toISOString().slice(0, 10);
  return bucket === "month" ? key.slice(0, 7) : key;
}

function bucketLabel(key: string, bucket: AdminAnalyticsBucket) {
  if (bucket === "hour") return `${key.slice(-2)}h`;
  if (bucket === "day") return `${key.slice(8, 10)}/${key.slice(5, 7)}`;
  const [year, month] = key.split("-").map(Number);
  return monthLabelFormatter.format(new Date(Date.UTC(year, month - 1, 1))).replace(".", "");
}

function bucketKeys(start: Date, end: Date, bucket: AdminAnalyticsBucket) {
  if (bucket === "hour") {
    const keys: string[] = [];
    let cursor = new Date(start);
    while (cursor < end) {
      keys.push(hourKey(cursor));
      cursor = new Date(cursor.getTime() + 3_600_000);
    }
    return Array.from(new Set(keys));
  }

  const startKey = saoPauloDateKey(start);
  const finalKey = endDateKey(end, start);
  if (bucket === "day") {
    const keys: string[] = [];
    for (let key = startKey; key <= finalKey; key = shiftDateKey(key, 1)) keys.push(key);
    return keys;
  }

  const keys: string[] = [];
  let year = Number(startKey.slice(0, 4));
  let month = Number(startKey.slice(5, 7));
  const finalYear = Number(finalKey.slice(0, 4));
  const finalMonth = Number(finalKey.slice(5, 7));
  while (year < finalYear || (year === finalYear && month <= finalMonth)) {
    keys.push(`${year}-${String(month).padStart(2, "0")}`);
    month += 1;
    if (month === 13) {
      year += 1;
      month = 1;
    }
  }
  return keys;
}

async function collectWindowMetrics(start: Date, end: Date): Promise<WindowMetrics> {
  if (end <= start) return emptyMetrics();
  const startEventDate = analyticsEventDate(saoPauloDateKey(start));
  const endEventDate = analyticsEventDate(endDateKey(end, start));
  // Return one summary instead of loading every visitor/order/session again
  // for each day, week, month and year. Keep the shared paid-order predicate.
  const [[summary], payments] = await Promise.all([
    prisma.$queryRaw<Array<Omit<WindowMetrics, "paidOrders" | "paidRevenueCents">>>`
      SELECT v.visitors, v."pageViews", o."createdOrders", o."canceledOrders",
        greatest(v.clicks, (SELECT count(*)::int FROM "WhatsAppClickEvent"
          WHERE "occurredAt" >= ${start} AND "occurredAt" < ${end})) AS "whatsappClicks",
        (SELECT count(DISTINCT "sessionHash")::int FROM "WhatsAppSessionDay"
          WHERE "firstSeenAt" >= ${start} AND "firstSeenAt" < ${end}) AS "whatsappSessions",
        (SELECT count(*)::int FROM "WhatsAppLead"
          WHERE "qualifiedAt" >= ${start} AND "qualifiedAt" < ${end}) AS "qualifiedLeads",
        (SELECT count(*)::int FROM "WhatsAppLead"
          WHERE "wonAt" >= ${start} AND "wonAt" < ${end}) AS "wonLeads"
      FROM (
        SELECT count(DISTINCT "visitorHash")::int AS visitors,
          coalesce(sum("pageViews"), 0)::int AS "pageViews",
          coalesce(sum("whatsappClicks"), 0)::int AS clicks
        FROM "AnalyticsVisitorDay"
        WHERE "eventDate" BETWEEN ${startEventDate}::date AND ${endEventDate}::date
      ) v CROSS JOIN (
        SELECT count(*)::int AS "createdOrders",
          count(*) FILTER (WHERE status = 'CANCELED')::int AS "canceledOrders"
        FROM "Order" WHERE "createdAt" >= ${start} AND "createdAt" < ${end}
      ) o
    `,
    prisma.payment.aggregate({
      where: { ...confirmedPaymentWhere, paidAt: { gte: start, lt: end } },
      _count: true,
      _sum: { amountCents: true }
    })
  ]);
  return {
    ...summary,
    paidOrders: payments._count,
    paidRevenueCents: payments._sum.amountCents || 0
  };
}

async function collectTrendWindow(start: Date, end: Date, bucket: AdminAnalyticsBucket) {
  if (end <= start) return { metrics: emptyMetrics(), trend: [] };
  const startEventDate = analyticsEventDate(saoPauloDateKey(start));
  const endEventDate = analyticsEventDate(endDateKey(end, start));
  const usePageViewDetails = bucket === "hour";
  const [visitorRows, visitorSummaryRows, orders, payments, clicks, sessions, leads] = await dashboardReads([
    () => usePageViewDetails
      ? prisma.sitePageView.findMany({
          where: { occurredAt: { gte: start, lt: end } },
          select: { occurredAt: true, visitorHash: true }
        })
      : prisma.analyticsVisitorDay.findMany({
          where: { eventDate: { gte: startEventDate, lte: endEventDate } },
          select: { eventDate: true, visitorHash: true, pageViews: true, whatsappClicks: true }
        }),
    () => usePageViewDetails
      ? prisma.analyticsVisitorDay.findMany({
          where: { eventDate: { gte: startEventDate, lte: endEventDate } },
          select: { visitorHash: true, pageViews: true, whatsappClicks: true }
        })
      : Promise.resolve([]),
    () => prisma.order.findMany({ where: { createdAt: { gte: start, lt: end } }, select: { createdAt: true, status: true } }),
    () => prisma.payment.findMany({
      where: { ...confirmedPaymentWhere, paidAt: { gte: start, lt: end } },
      select: { paidAt: true, amountCents: true }
    }),
    () => prisma.whatsAppClickEvent.findMany({
      where: { occurredAt: { gte: start, lt: end } },
      select: { occurredAt: true, sessionHash: true }
    }),
    () => prisma.whatsAppSessionDay.findMany({
      where: { firstSeenAt: { gte: start, lt: end } },
      select: { firstSeenAt: true, sessionHash: true }
    }),
    () => prisma.whatsAppLead.findMany({
      where: {
        OR: [
          { qualifiedAt: { gte: start, lt: end } },
          { wonAt: { gte: start, lt: end } }
        ]
      },
      select: { qualifiedAt: true, wonAt: true }
    })
  ]);

  const rows = new Map(bucketKeys(start, end, bucket).map((key) => [key, emptyTrendAccumulator()]));
  const visitorHashes = new Set<string>();
  let pageViewTotal = 0;
  let accumulatedClicks = 0;

  if (usePageViewDetails) {
    for (const view of visitorRows as Array<{ occurredAt: Date; visitorHash: string }>) {
      const row = rows.get(bucketKey(view.occurredAt, bucket));
      if (!row) continue;
      row.visitorHashes.add(view.visitorHash);
      row.pageViews += 1;
    }
    for (const view of visitorSummaryRows) {
      visitorHashes.add(view.visitorHash);
      pageViewTotal += view.pageViews;
      accumulatedClicks += view.whatsappClicks;
    }
    if (!visitorSummaryRows.length) {
      for (const view of visitorRows as Array<{ occurredAt: Date; visitorHash: string }>) visitorHashes.add(view.visitorHash);
      pageViewTotal = visitorRows.length;
    }
  } else {
    for (const view of visitorRows as Array<{ eventDate: Date; visitorHash: string; pageViews: number; whatsappClicks: number }>) {
      const row = rows.get(eventDateBucket(view.eventDate, bucket));
      if (!row) continue;
      row.visitorHashes.add(view.visitorHash);
      row.pageViews += view.pageViews;
      row.whatsappClicks += view.whatsappClicks;
      visitorHashes.add(view.visitorHash);
      pageViewTotal += view.pageViews;
      accumulatedClicks += view.whatsappClicks;
    }
  }

  for (const order of orders) {
    const row = rows.get(bucketKey(order.createdAt, bucket));
    if (!row) continue;
    row.createdOrders += 1;
    if (order.status === "CANCELED") row.canceledOrders += 1;
  }
  for (const payment of payments) {
    if (!payment.paidAt) continue;
    const row = rows.get(bucketKey(payment.paidAt, bucket));
    if (!row) continue;
    row.paidOrders += 1;
    row.paidRevenueCents += payment.amountCents;
  }
  for (const click of clicks) {
    const row = rows.get(bucketKey(click.occurredAt, bucket));
    if (!row) continue;
    if (usePageViewDetails) row.whatsappClicks += 1;
  }
  for (const session of sessions) {
    const row = rows.get(bucketKey(session.firstSeenAt, bucket));
    if (!row) continue;
    row.whatsappSessionHashes.add(session.sessionHash);
  }
  for (const lead of leads) {
    if (lead.qualifiedAt >= start && lead.qualifiedAt < end) {
      const row = rows.get(bucketKey(lead.qualifiedAt, bucket));
      if (row) row.qualifiedLeads += 1;
    }
    if (lead.wonAt && lead.wonAt >= start && lead.wonAt < end) {
      const row = rows.get(bucketKey(lead.wonAt, bucket));
      if (row) row.wonLeads += 1;
    }
  }

  const trend = Array.from(rows.entries()).map(([key, row]) => ({
    key,
    label: bucketLabel(key, bucket),
    visitors: row.visitorHashes.size,
    pageViews: row.pageViews,
    createdOrders: row.createdOrders,
    canceledOrders: row.canceledOrders,
    paidOrders: row.paidOrders,
    paidRevenueCents: row.paidRevenueCents,
    whatsappClicks: row.whatsappClicks,
    whatsappSessions: row.whatsappSessionHashes.size,
    qualifiedLeads: row.qualifiedLeads,
    wonLeads: row.wonLeads
  }));

  return {
    metrics: {
      visitors: visitorHashes.size,
      pageViews: pageViewTotal,
      createdOrders: orders.length,
      canceledOrders: orders.filter((order) => order.status === "CANCELED").length,
      paidOrders: payments.length,
      paidRevenueCents: payments.reduce((sum, payment) => sum + payment.amountCents, 0),
      whatsappClicks: Math.max(clicks.length, accumulatedClicks),
      whatsappSessions: new Set(sessions.map((session) => session.sessionHash)).size,
      qualifiedLeads: leads.filter((lead) => lead.qualifiedAt >= start && lead.qualifiedAt < end).length,
      wonLeads: leads.filter((lead) => lead.wonAt && lead.wonAt >= start && lead.wonAt < end).length
    },
    trend
  };
}

const PRODUCT_LEADERBOARD_KEYS: ProductLeaderboardKey[] = [
  "views",
  "addToCartQuantity",
  "orderedUnits",
  "orderCount",
  "paidUnits",
  "paidRevenueCents"
];

async function productPeriodRows(start: Date, end: Date) {
  const startEventDate = analyticsEventDate(saoPauloDateKey(start));
  const endEventDate = analyticsEventDate(endDateKey(end, start));
  // One row per product, with the latest snapshot and sums from the same
  // database snapshot. A product has at most one record per event date.
  return prisma.$queryRaw<Array<{
    productKey: string;
    productId: string | null;
    productSlug: string;
    productName: string;
    brandName: string;
    categoryName: string;
    image: string;
  } & Record<ProductLeaderboardKey, number>>>`
    SELECT * FROM (
      SELECT DISTINCT ON ("productKey")
        "productKey", "productId", "productSlug", "productName", "brandName", "categoryName", image,
        (sum(views) OVER product)::float8 AS views,
        (sum("addToCartQuantity") OVER product)::float8 AS "addToCartQuantity",
        (sum("orderedUnits") OVER product)::float8 AS "orderedUnits",
        (sum("orderCount") OVER product)::float8 AS "orderCount",
        (sum("paidUnits") OVER product)::float8 AS "paidUnits",
        (sum("paidRevenueCents") OVER product)::float8 AS "paidRevenueCents"
      FROM "ProductDailyMetric"
      WHERE "eventDate" BETWEEN ${startEventDate}::date AND ${endEventDate}::date
      WINDOW product AS (PARTITION BY "productKey")
      ORDER BY "productKey", "eventDate" DESC
    ) ranked
    WHERE "productSlug" <> ''
  `;
}

async function productLeaderboards(currentStart: Date, currentEnd: Date, previousStart: Date, previousEnd: Date) {
  const [currentRows, previousRows] = await dashboardReads([
    () => productPeriodRows(currentStart, currentEnd),
    () => productPeriodRows(previousStart, previousEnd)
  ]);

  const result = {} as Record<ProductLeaderboardKey, Array<(typeof currentRows)[number] & { rank: number; previousRank: number | null; rankChange: number | null }>>;
  const currentByKey = new Map(currentRows.map((row) => [row.productKey, row]));
  for (const metric of PRODUCT_LEADERBOARD_KEYS) {
    const current = rankProductMetricRows(
      currentRows.map((row) => ({ productKey: row.productKey, value: row[metric], tieBreaker: row.paidRevenueCents }))
    );
    const previousRanks = new Map(
      rankProductMetricRows(
        previousRows.map((row) => ({ productKey: row.productKey, value: row[metric], tieBreaker: row.paidRevenueCents }))
      ).map((row) => [row.productKey, row.rank])
    );
    result[metric] = current
      .slice(0, 10)
      .map((ranked) => {
        const row = currentByKey.get(ranked.productKey)!;
        const previousRank = previousRanks.get(ranked.productKey) || null;
        return { ...row, rank: ranked.rank, previousRank, rankChange: previousRank ? previousRank - ranked.rank : null };
      });
  }
  return result;
}

async function metricStartDates() {
  const [visitor, whatsappSession, order, payment, lead] = await dashboardReads([
    () => prisma.analyticsVisitorDay.findFirst({ orderBy: { eventDate: "asc" }, select: { eventDate: true } }),
    () => prisma.whatsAppSessionDay.findFirst({ orderBy: { firstSeenAt: "asc" }, select: { firstSeenAt: true } }),
    () => prisma.order.findFirst({ orderBy: { createdAt: "asc" }, select: { createdAt: true } }),
    () => prisma.payment.findFirst({ where: confirmedPaymentWhere, orderBy: { paidAt: "asc" }, select: { paidAt: true } }),
    () => prisma.whatsAppLead.findFirst({ orderBy: { qualifiedAt: "asc" }, select: { qualifiedAt: true } })
  ]);
  return {
    visitors: visitor?.eventDate || null,
    pageViews: visitor?.eventDate || null,
    whatsappSessions: whatsappSession?.firstSeenAt || null,
    createdOrders: order?.createdAt || null,
    paidOrders: payment?.paidAt || null,
    paidRevenueCents: payment?.paidAt || null,
    qualifiedLeads: lead?.qualifiedAt || null
  } satisfies Record<BusinessMetricKey, Date | null>;
}

function periodLabel(period: AdminAnalyticsPeriod) {
  if (period === "today") return "Hoje";
  if (period === "week") return "Esta semana";
  if (period === "month") return "Este mes";
  return "Este ano";
}

function comparisonLabel(comparison: AdminAnalyticsComparison) {
  return comparison === "previous_year" ? "Mesmo periodo do ano anterior" : "Periodo anterior";
}

async function calculateAdminBusinessAnalytics(
  period: AdminAnalyticsPeriod,
  comparison: AdminAnalyticsComparison,
  now: Date
) {
  const window = adminAnalyticsWindow(period, comparison, now);
  const [currentWindow, previousWindow, starts, leaderboards] = await finishDashboardReads([
    collectTrendWindow(window.currentStart, window.currentEnd, window.bucket),
    collectTrendWindow(window.comparisonStart, window.comparisonEnd, window.bucket),
    metricStartDates(),
    productLeaderboards(window.currentStart, window.currentEnd, window.comparisonStart, window.comparisonEnd)
  ]);
  const current = currentWindow.metrics;
  const previous = previousWindow.metrics;
  const currentTrend = currentWindow.trend;
  const previousTrend = previousWindow.trend;

  const kpis = Object.fromEntries(
    BUSINESS_METRIC_KEYS.map((key) => [key, analyticsChange(current[key], previous[key], Boolean(starts[key] && starts[key]! < window.comparisonEnd))])
  ) as Record<BusinessMetricKey, ReturnType<typeof analyticsChange>>;

  return {
    available: true as const,
    period,
    comparison,
    periodLabel: periodLabel(period),
    comparisonLabel: comparisonLabel(comparison),
    window: {
      currentStart: window.currentStart.toISOString(),
      currentEnd: window.currentEnd.toISOString(),
      comparisonStart: window.comparisonStart.toISOString(),
      comparisonEnd: window.comparisonEnd.toISOString()
    },
    current,
    previous,
    kpis,
    trend: currentTrend.map((point, index) => ({
      ...point,
      previous: previousTrend[index] || null
    })),
    funnel: {
      whatsappClickToLeadRate: current.whatsappSessions ? Math.round((current.qualifiedLeads / current.whatsappSessions) * 1000) / 10 : null,
      orderToPaidRate: current.createdOrders ? Math.round((current.paidOrders / current.createdOrders) * 1000) / 10 : null
    },
    leaderboards
  };
}

function unavailableAdminBusinessAnalytics(
  period: AdminAnalyticsPeriod,
  comparison: AdminAnalyticsComparison,
  now: Date
) {
  const window = adminAnalyticsWindow(period, comparison, now);
  const current = emptyMetrics();
  const previous = emptyMetrics();
  const kpis = Object.fromEntries(
    BUSINESS_METRIC_KEYS.map((key) => [key, analyticsChange(0, 0, false)])
  ) as Record<BusinessMetricKey, ReturnType<typeof analyticsChange>>;
  const leaderboards: Awaited<ReturnType<typeof productLeaderboards>> = {
    views: [],
    addToCartQuantity: [],
    orderedUnits: [],
    orderCount: [],
    paidUnits: [],
    paidRevenueCents: []
  };

  return {
    available: false as const,
    period,
    comparison,
    periodLabel: periodLabel(period),
    comparisonLabel: comparisonLabel(comparison),
    window: {
      currentStart: window.currentStart.toISOString(),
      currentEnd: window.currentEnd.toISOString(),
      comparisonStart: window.comparisonStart.toISOString(),
      comparisonEnd: window.comparisonEnd.toISOString()
    },
    current,
    previous,
    kpis,
    trend: bucketKeys(window.currentStart, window.currentEnd, window.bucket).map((key) => ({
      key,
      label: bucketLabel(key, window.bucket),
      ...emptyMetrics(),
      previous: null
    })),
    funnel: {
      whatsappClickToLeadRate: null,
      orderToPaidRate: null
    },
    leaderboards
  };
}

const getCachedAdminBusinessAnalytics = unstable_cache(
  async (period: AdminAnalyticsPeriod, comparison: AdminAnalyticsComparison) =>
    trackCacheRefresh(calculateAdminBusinessAnalytics(period, comparison, new Date())),
  ["admin-business-analytics-v2"],
  { revalidate: 30 }
);

export async function getAdminBusinessAnalytics(rawPeriod: unknown, rawComparison: unknown, now?: Date) {
  const period = parseAdminAnalyticsPeriod(rawPeriod);
  const comparison = parseAdminAnalyticsComparison(rawComparison);
  try {
    return now
      ? await calculateAdminBusinessAnalytics(period, comparison, now)
      : await getCachedAdminBusinessAnalytics(period, comparison);
  } catch (error) {
    console.error("[admin-analytics] analytics unavailable", {
      period,
      comparison,
      message: error instanceof Error ? error.message : String(error)
    });
    return unavailableAdminBusinessAnalytics(period, comparison, now || new Date());
  }
}

export async function rebuildAnalyticsPeriodAggregate(
  periodType: "DAY" | "WEEK" | "MONTH" | "YEAR",
  start: Date,
  end: Date
) {
  const metrics = await collectWindowMetrics(start, end);
  const periodStart = analyticsEventDate(saoPauloDateKey(start));
  const periodEnd = analyticsEventDate(endDateKey(end, start));
  return prisma.analyticsPeriodAggregate.upsert({
    where: { periodType_periodStart: { periodType, periodStart } },
    create: { periodType, periodStart, periodEnd, ...metrics, calculatedAt: new Date() },
    update: { periodEnd, ...metrics, calculatedAt: new Date() }
  });
}
