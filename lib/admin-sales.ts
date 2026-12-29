import { Prisma } from "@/src/generated/prisma/client";
import { simulatedPaymentConfirmedStatus } from "@/lib/payments";

// Same payment population as confirmedPaymentWhere. One winning payment per
// order and at most one cumulative refund per payment, even across retries.
// A review/dispute may retain a previously verified amount. Pending amounts
// and order cancellation are never additional deductions.
export const confirmedSalesSql = Prisma.sql`
  SELECT p."orderId", p.status, p."providerStatus", p."paidAt",
    greatest(p."amountCents", 0) - coalesce(r."refundedCents", 0) AS "netCents"
  FROM "Payment" p
  JOIN "Order" o ON o.id = p."orderId"
  LEFT JOIN "PaymentRefund" r ON r."paymentId" = p.id
    AND p.provider = 'MERCADO_PAGO'
    AND p."providerPaymentId" <> '' AND r."providerPaymentId" = p."providerPaymentId"
    AND r."paidCents" = p."amountCents" AND r."paidCents" = o."totalCents"
    AND r."verifiedAt" IS NOT NULL
    AND r."refundedCents" BETWEEN 1 AND p."amountCents"
  WHERE p.status = 'PAID' AND p."paidAt" IS NOT NULL
    AND p."providerStatus" IS DISTINCT FROM ${simulatedPaymentConfirmedStatus}
`;

export function salesWindowSql(start: Date, end: Date) {
  return Prisma.sql`
    SELECT "paidAt", "netCents" FROM (${confirmedSalesSql}) sales
    WHERE "paidAt" >= ${start} AND "paidAt" < ${end}
  `;
}

export const linkedSalesSql = Prisma.sql`
  SELECT sales.* FROM (${confirmedSalesSql}) sales
  WHERE EXISTS (SELECT 1 FROM "WhatsAppLead" l WHERE l."orderId" = sales."orderId")
`;
