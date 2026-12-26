import { Prisma, type PrismaClient } from "@/src/generated/prisma/client";
import { jtFreightChargeMode, jtFreightStatus } from "./freight-policy";
import { simulatedPaymentConfirmedStatus } from "./payments";
import { freightTotals } from "./freight-profit";
import { saoPauloDateKey, saoPauloDateTime, shiftDateKey } from "./admin-analytics-core";

// Only the winning payment can put this order on hold. Legacy records may
// have the sync error but no review row. Do not mutate either source.
const amountConflict = Prisma.sql`(
  COALESCE(p."syncError", '') LIKE 'Valor Mercado Pago não confere:%'
  OR EXISTS (
    SELECT 1 FROM "PaymentReviewIssue" i
    WHERE i."orderId" = o.id AND i.kind = 'AMOUNT_MISMATCH' AND i."providerPaymentId" = p."providerPaymentId"
  )
)`;

// SQL counterpart of hasSettledJtFreight. The write gate and the paginated
// report share this predicate. The integration test compares it with the UI.
export function settledJtSql(simulation: boolean) {
  const receipt = simulation ? Prisma.sql`
    p.provider = 'SIMULATED' AND p.method = 'SIMULATED'
    AND p."providerStatus" = ${simulatedPaymentConfirmedStatus}
  ` : Prisma.sql`
    (p.provider = 'SIMULATED' AND (
      (p.method = 'PIX' AND p."providerStatus" = 'manual_pix_confirmed') OR
      (p.method = 'SIMULATED' AND p."providerStatus" = 'manual_transfer_confirmed')
    )) OR (
      p.provider = 'MERCADO_PAGO' AND p."providerStatus" = 'approved'
      AND p."providerPaymentId" <> ''
      AND NOT ${amountConflict}
      AND COALESCE(p."syncError", '') NOT IN (
        'Mercado Pago retornou refunded.', 'Mercado Pago retornou charged_back.', 'Mercado Pago retornou in_mediation.'
      )
      AND NOT EXISTS (
        SELECT 1 FROM "PaymentReviewIssue" i
        WHERE i."orderId" = o.id AND i.kind = 'PAYMENT_DISPUTE' AND i."providerPaymentId" = p."providerPaymentId"
      )
    )
  `;
  return Prisma.sql`
    o.status IN ('PAID', 'FULFILLING', 'SHIPPED') AND o."shippingQuoteStatus" = ${jtFreightStatus}
    AND o."subtotalCents" > 0 AND o."discountCents" BETWEEN 0 AND o."subtotalCents"
    AND o."shippingCents" BETWEEN 1 AND o."totalCents"
    AND o."subtotalCents"::bigint - o."discountCents" + o."shippingCents" = o."totalCents"
    AND o."shippingQuoteSnapshot" @> jsonb_build_object('chargeMode', ${jtFreightChargeMode}::text,
      'goodsCents', o."subtotalCents", 'freightAmountCents', o."shippingCents")
    AND (o."shippingQuoteSnapshot" @> jsonb_build_object('collectedOnWebsiteCents', o."shippingCents")
      OR NOT (o."shippingQuoteSnapshot" ?| array['collectedOnWebsiteCents','policyVersion']))
    AND p.status = 'PAID' AND p."paidAt" IS NOT NULL AND p."amountCents" = o."totalCents"
    AND p."providerStatusDetail" IS DISTINCT FROM 'partially_refunded'
    AND (${receipt})
  `;
}

const pageSize = 25;
type Period = "all" | "today" | "month" | "last-month";
type Filter = "all" | "pending" | "loss" | "unshipped" | "shipped" | "reconciled";

export function jtLedgerPath(show: Filter, period: Period, page = 1) {
  const params = new URLSearchParams({ show });
  if (period !== "all") params.set("period", period);
  if (page > 1) params.set("page", String(page));
  return `/admin/frete?${params}`;
}

export function jtPaidRange(period: Period, now: Date) {
  if (period === "all") return null;
  const today = saoPauloDateKey(now);
  if (period === "today") return { start: saoPauloDateTime(today), end: saoPauloDateTime(shiftDateKey(today, 1)) };
  const [year, month] = today.split("-").map(Number);
  const monthStart = (offset: number) =>
    saoPauloDateTime(new Date(Date.UTC(year, month - 1 + offset, 1)).toISOString().slice(0, 10));
  const offset = period === "last-month" ? -1 : 0;
  return { start: monthStart(offset), end: monthStart(offset + 1) };
}

type Row = {
  orderNumber: string; city: string; state: string; shipped: boolean; shippingCents: number;
  trackingCode: string | null; actualCostCents: number | null;
};
type Totals = {
  reviewCount: number; reviewPaid: bigint; reviewOrders: string[];
  total: number; pending: number; losses: number; unshipped: number;
  collected: bigint; matched: bigint; paid: bigint; page: number; pages: number;
  selected: number; selectedPending: number; selectedLosses: number;
  selectedCollected: bigint; selectedMatched: bigint; selectedPaid: bigint; lossAmount: bigint;
};

// The same aggregate is used for every tab, independently of the page window.
const amounts = Prisma.sql`
  count(*)::int AS total, (count(*) FILTER (WHERE cost IS NULL))::int AS pending,
  (count(*) FILTER (WHERE cost > freight))::int AS losses,
  COALESCE(sum(freight), 0) AS collected, COALESCE(sum(freight) FILTER (WHERE cost IS NOT NULL), 0) AS matched,
  COALESCE(sum(cost), 0) AS paid
`;

export async function readJtLedger(db: Pick<PrismaClient, "$queryRaw">, simulation: boolean,
  query: Record<string, string | string[] | undefined>, now = new Date()) {
  const period: Period = query.period === "today" || query.period === "month" || query.period === "last-month" ? query.period : "all";
  const range = jtPaidRange(period, now);
  // Payment.paidAt is a UTC timestamp without time zone. Keep the column bare
  // PrismaPg binds Date as a timestamp with no zone in raw SQL. Preserve the Z
  // in both ISO strings so the session time zone cannot shift midnight again.
  const byPaymentDate = range ? Prisma.sql`
    AND p."paidAt" >= (${range.start.toISOString()}::timestamptz AT TIME ZONE 'UTC')
    AND p."paidAt" < (${range.end.toISOString()}::timestamptz AT TIME ZONE 'UTC')
  ` : Prisma.empty;
  const filter: Filter = query.show === "pending" || query.show === "loss" || query.show === "unshipped" ||
    query.show === "shipped" || query.show === "reconciled" ? query.show : "all";
  const requested = typeof query.page === "string" && /^\d{1,9}$/.test(query.page) ? Math.max(1, Number(query.page)) : 1;
  const condition = {
    all: Prisma.empty,
    pending: Prisma.sql`WHERE cost IS NULL`,
    reconciled: Prisma.sql`WHERE cost IS NOT NULL`,
    loss: Prisma.sql`WHERE cost > freight`,
    shipped: Prisma.sql`WHERE shipped`,
    unshipped: Prisma.sql`WHERE NOT shipped`
  }[filter];

  // One snapshot for all totals, filters and page rows, even during edits.
  // Only fetch addresses and tracking codes for the requested 25 rows.
  const result = await db.$queryRaw<Array<Totals & Row>>(Prisma.sql`
    WITH ledger AS (
      SELECT o.id, o."createdAt", o."orderNumber", o.status = 'SHIPPED' AS shipped,
        o."shippingCents" AS freight, CASE WHEN d."actualCostCents" > 0 THEN d."actualCostCents" END AS cost
      FROM "Order" o JOIN "Payment" p ON p."orderId" = o.id
      LEFT JOIN "JtDispatch" d ON d."orderId" = o.id
      WHERE ${settledJtSql(simulation)} ${byPaymentDate}
    ), review_costs AS (
      SELECT count(*)::int AS "reviewCount", COALESCE(sum(d."actualCostCents"), 0) AS "reviewPaid",
        (array_agg(o."orderNumber" ORDER BY p."paidAt" DESC, o."orderNumber"))[1:5] AS "reviewOrders"
      FROM "Order" o JOIN "Payment" p ON p."orderId" = o.id
      JOIN "JtDispatch" d ON d."orderId" = o.id
      WHERE NOT ${simulation} AND o.status = 'SHIPPED' AND o."shippingQuoteStatus" = ${jtFreightStatus}
        AND p.provider = 'MERCADO_PAGO' AND p.status = 'PAID' AND p."paidAt" IS NOT NULL
        AND d."actualCostCents" > 0 AND ${amountConflict} ${byPaymentDate}
    ), filtered AS (
      SELECT * FROM ledger ${condition}
    ), totals AS (
      SELECT ${amounts}, (count(*) FILTER (WHERE NOT shipped))::int AS unshipped
      FROM ledger
    ), subtotal AS (
      SELECT ${amounts}, COALESCE(sum(cost - freight) FILTER (WHERE cost > freight), 0) AS deficit
      FROM filtered
    ), bounds AS (
      SELECT t.*, r.*, s.total AS selected, s.pending AS "selectedPending", s.losses AS "selectedLosses",
        s.collected AS "selectedCollected", s.matched AS "selectedMatched", s.paid AS "selectedPaid",
        s.deficit AS "lossAmount", GREATEST(1, ceil(s.total::numeric / ${pageSize})::int) AS pages
      FROM totals t CROSS JOIN subtotal s CROSS JOIN review_costs r
    ), paging AS (
      SELECT *, LEAST(pages, ${requested}::int) AS page FROM bounds
    )
    SELECT b.*, l."orderNumber", o.city, o.state, l.shipped, l.freight AS "shippingCents",
      d."trackingCode", l.cost AS "actualCostCents"
    FROM paging b LEFT JOIN LATERAL (
      SELECT * FROM filtered ORDER BY "createdAt" DESC, "orderNumber" ASC
      LIMIT ${pageSize} OFFSET ((b.page - 1) * ${pageSize})
    ) l ON true
    LEFT JOIN "Order" o ON o.id = l.id LEFT JOIN "JtDispatch" d ON d."orderId" = l.id
    ORDER BY l."createdAt" DESC, l."orderNumber" ASC
  `);
  const { total, pending, losses, unshipped, collected, matched, paid, page, pages } = result[0];
  const summary = freightTotals(total, total - pending, Number(collected), Number(matched), Number(paid), losses);
  const { selected, selectedPending, selectedLosses, selectedCollected, selectedMatched, selectedPaid, lossAmount } = result[0];
  const selection = {
    ...freightTotals(selected, selected - selectedPending, Number(selectedCollected), Number(selectedMatched),
      Number(selectedPaid), selectedLosses),
    total: selected, lossAmount: selected > selectedPending ? Number(lossAmount) : null,
    first: selected ? (page - 1) * pageSize + 1 : 0,
    last: Math.min(page * pageSize, selected)
  };
  const rows = result.filter(row => row.orderNumber !== null).map(row => ({
    orderNumber: row.orderNumber, city: row.city, state: row.state, shipped: row.shipped,
    shippingCents: row.shippingCents, jtDispatch: row.trackingCode === null ? null : {
      trackingCode: row.trackingCode, actualCostCents: row.actualCostCents
    }
  }));
  const reviewCosts = { count: result[0].reviewCount, paid: Number(result[0].reviewPaid), orders: result[0].reviewOrders ?? [] };
  return { summary, selection, rows, total, unshipped, filter, period, page, pages, reviewCosts };
}
