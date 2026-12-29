import "server-only";

import { prisma } from "@/lib/db";
import { Prisma } from "@/src/generated/prisma/client";

export const paymentReviewKinds = [
  "AMOUNT_MISMATCH",
  "CANCELED_APPROVAL",
  "MULTIPLE_APPROVALS",
  "PAYMENT_DISPUTE",
  "SETTLEMENT_BLOCKED",
  "LONG_PENDING"
] as const;

export type PaymentReviewKind = typeof paymentReviewKinds[number];
export type PaymentReviewFilter = PaymentReviewKind;
export const paymentReviewPendingHours = 24;

const pageSize = 25;

type PaymentReviewRow = {
  key: string;
  orderId: string;
  orderNumber: string;
  kind: PaymentReviewKind;
  evidence: "recorded" | "legacy" | "aging";
  orderStatus: string;
  providerStatus: string | null;
  providerPaymentId: string | null;
  expectedCents: number | null;
  observedCents: number | null;
  observedAt: Date;
};

type QueueRecord = { total: number; page: number; pageCount: number } &
  (PaymentReviewRow | { [K in keyof PaymentReviewRow]: null });

export async function getPaymentReviewQueue({ kind, page = 1 }: { kind?: PaymentReviewFilter; page?: number } = {}) {
  // Prisma stores these Order timestamps as UTC in a column without a time zone.
  const cutoff = new Date(Date.now() - paymentReviewPendingHours * 3_600_000).toISOString();
  const requestedPage = Number.isInteger(page) && page > 0 ? Math.min(page, 1_000_000) : 1;
  const filter = kind && paymentReviewKinds.includes(kind) ? Prisma.sql`WHERE "kind" = ${kind}` : Prisma.empty;

  const result = await prisma.$queryRaw<QueueRecord[]>(Prisma.sql`
    WITH recorded AS (
      SELECT
        issue."orderId",
        'recorded:' || issue."id" AS "key",
        orders."orderNumber",
        issue."kind"::text AS "kind",
        'recorded' AS "evidence",
        orders."status"::text AS "orderStatus",
        issue."providerStatus",
        issue."providerPaymentId",
        issue."expectedCents",
        issue."observedCents",
        issue."firstSeenAt" AS "observedAt"
      FROM "PaymentReviewIssue" AS issue
      JOIN "Order" AS orders ON orders."id" = issue."orderId"
    ),
    legacy AS (
      SELECT
        orders."id" AS "orderId",
        'legacy:' || payment."id" || ':' || signal."kind" AS "key",
        orders."orderNumber",
        signal."kind",
        'legacy' AS "evidence",
        orders."status"::text AS "orderStatus",
        payment."providerStatus",
        payment."providerPaymentId",
        orders."totalCents" AS "expectedCents",
        NULL::integer AS "observedCents",
        payment."updatedAt" AS "observedAt"
      FROM "Payment" AS payment
      JOIN "Order" AS orders ON orders."id" = payment."orderId"
      LEFT JOIN "PaymentRefund" AS refund ON refund."paymentId" = payment."id"
        AND refund."providerPaymentId" = payment."providerPaymentId" AND refund."state" <> 'NONE'
      CROSS JOIN LATERAL (
        VALUES
          ('AMOUNT_MISMATCH', payment."syncError" LIKE 'Valor Mercado Pago não confere:%'),
          ('CANCELED_APPROVAL', orders."status" = 'CANCELED' AND payment."providerStatus" = 'approved'),
          ('PAYMENT_DISPUTE', payment."providerStatus" IN ('refunded', 'charged_back', 'in_mediation')
            OR payment."providerStatusDetail" = 'partially_refunded' OR refund."paymentId" IS NOT NULL
            OR payment."syncError" IN ('Mercado Pago retornou refunded.', 'Mercado Pago retornou charged_back.', 'Mercado Pago retornou in_mediation.')),
          ('SETTLEMENT_BLOCKED', orders."status" <> 'CANCELED' AND payment."providerStatus" = 'approved'
            AND (payment."status" <> 'PAID' OR payment."paidAt" IS NULL)
            AND (payment."syncError" IS NULL OR payment."syncError" NOT LIKE 'Valor Mercado Pago não confere:%'))
      ) AS signal ("kind", "matched")
      WHERE payment."provider" = 'MERCADO_PAGO' AND signal."matched"
        AND NOT EXISTS (
          SELECT 1 FROM recorded
          WHERE recorded."orderId" = orders."id" AND recorded."kind" = signal."kind"
            AND (signal."kind" <> 'PAYMENT_DISPUTE' OR payment."providerPaymentId" IS NULL
              OR recorded."providerPaymentId" = payment."providerPaymentId")
        )
    ),
    anomalies AS (
      SELECT * FROM recorded UNION ALL SELECT * FROM legacy
    ),
    aging AS (
      SELECT
        orders."id" AS "orderId",
        'pending:' || payment."id" AS "key",
        orders."orderNumber",
        'LONG_PENDING' AS "kind",
        'aging' AS "evidence",
        orders."status"::text AS "orderStatus",
        payment."providerStatus",
        payment."providerPaymentId",
        orders."totalCents" AS "expectedCents",
        NULL::integer AS "observedCents",
        orders."createdAt" AS "observedAt"
      FROM "Payment" AS payment
      JOIN "Order" AS orders ON orders."id" = payment."orderId"
      WHERE orders."status" = 'PENDING_PAYMENT' AND orders."createdAt" <= (${cutoff}::timestamptz AT TIME ZONE 'UTC')
        AND payment."provider" = 'MERCADO_PAGO' AND payment."status" = 'PENDING' AND payment."paidAt" IS NULL
        AND COALESCE(payment."providerStatus", '') IN ('', 'preference_created', 'preference_reconciled', 'pending', 'in_process', 'authorized')
        AND NOT EXISTS (SELECT 1 FROM anomalies WHERE anomalies."orderId" = orders."id")
    ),
    reviews AS (
      SELECT * FROM anomalies UNION ALL SELECT * FROM aging
    ),
    filtered AS (
      SELECT * FROM reviews ${filter}
    ),
    totals AS (
      SELECT COUNT(*)::integer AS "total",
        GREATEST(CEIL(COUNT(*)::numeric / ${pageSize})::integer, 1) AS "pageCount"
      FROM filtered
    ),
    pager AS (
      SELECT totals.*, LEAST(${requestedPage}, totals."pageCount")::integer AS "page"
      FROM totals
    )
    SELECT pager.*, review."key", review."orderId", review."orderNumber", review."kind", review."evidence", review."orderStatus",
      review."providerStatus", review."providerPaymentId", review."expectedCents", review."observedCents", review."observedAt"
    FROM pager
    LEFT JOIN LATERAL (
      SELECT * FROM filtered
      ORDER BY ("evidence" = 'aging'), "observedAt" DESC, "key"
      LIMIT ${pageSize} OFFSET ((pager."page" - 1) * ${pageSize})
    ) AS review ON true
    ORDER BY (review."evidence" = 'aging'), review."observedAt" DESC, review."key"
  `);

  const { total = 0, pageCount = 1, page: currentPage = 1 } = result[0] ?? {};
  const rows: PaymentReviewRow[] = result.filter(
    (record): record is QueueRecord & PaymentReviewRow => record.key !== null
  );
  return { rows, total, pageCount, page: currentPage };
}
