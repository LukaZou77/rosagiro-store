import "server-only";

import { prisma } from "@/lib/db";
import type { AdminLocale } from "@/lib/admin-i18n";
import { buyerPaymentAdjustmentSelect } from "@/lib/buyer-payment-adjustment";
import { orderRefundSelect, orderRefundView, type RefundView } from "@/lib/order-refund-view";
import { noticeKind, legacyReceiptPrefix, rejectedNoticePrefix } from "@/lib/mercado-pago-notice";
import {
  buildPaymentConfigDiagnostics,
  type PaymentDiagnosticCheck,
  type PaymentDiagnosticSeverity,
  type PaymentDiagnosticStatus
} from "@/lib/payment-config-diagnostics";
import { isPaymentConfirmed, paymentMethodLabel, paymentProviderLabel, paymentStatusLabel } from "@/lib/payments";
import { configuredMercadoPagoInstallments, getStoreProfile } from "@/lib/store-profile";

export { buildPaymentConfigDiagnostics };
export type { PaymentDiagnosticCheck, PaymentDiagnosticSeverity, PaymentDiagnosticStatus };

export type RecentPaymentDiagnostic = {
  id: string;
  orderNumber: string;
  orderStatus: string;
  amountCents: number;
  provider: string;
  providerLabel: string;
  method: string;
  methodLabel: string;
  status: string;
  confirmed: boolean;
  refund: RefundView | null;
  statusLabel: string;
  providerPreferenceId: string | null;
  providerPaymentId: string | null;
  providerExternalReference: string | null;
  providerStatus: string | null;
  providerStatusDetail: string | null;
  syncError: string | null;
  lastWebhookAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type RecentWebhookDiagnostic = {
  id: string;
  providerEventId: string | null;
  requestId: string | null;
  dataId: string | null;
  eventType: string | null;
  action: string | null;
  kind: ReturnType<typeof noticeKind> | "external" | "resolved" | "card_validation";
  eventCount: number;
  outcome: string | null;
  signatureValid: boolean;
  processedAt: Date | null;
  createdAt: Date;
};

export type PaymentDiagnosticSnapshot = {
  status: PaymentDiagnosticStatus;
  statusLabel: string;
  fallbackMessage: string;
  modeLabel: string;
  mercadoPagoMaxInstallments: number;
  webhookEndpointPath: string;
  configChecks: PaymentDiagnosticCheck[];
  recentPayments: RecentPaymentDiagnostic[];
  recentWebhookEvents: RecentWebhookDiagnostic[];
  counts: {
    mercadoPagoPayments: number;
    localPayments: number;
    pendingPayments: number;
    webhookEvents: number;
    invalidWebhookSignatures: number;
    legacyReceipts: number;
    stalledWebhooks: number;
  };
};

type ArchivedNotice = Omit<RecentWebhookDiagnostic, "kind"> & {
  dedupeKey: string;
  stalledCount: number;
};

function recentNotices() {
  // Group before limiting. The latest event supplies the IDs and action, but
  // an older unfinished delivery must remain visible until explicitly cleared.
  const cutoff = new Date(Date.now() - 5 * 60_000);
  return prisma.$queryRaw<ArchivedNotice[]>`
    WITH notices AS (
      SELECT id, "dedupeKey", "providerEventId", "requestId", "dataId", "eventType",
             action, "signatureValid", "processedAt", "createdAt",
             CASE WHEN provider = 'MERCADO_PAGO' AND "signatureValid" AND "eventType" = 'payment'
                  THEN NULLIF("dataId", '') END AS "paymentId"
      FROM "PaymentWebhookEvent"
    ), ranked AS (
      SELECT n.*, c.outcome, c."checkedAt",
             ROW_NUMBER() OVER (bucket ORDER BY n."createdAt" DESC, n.id DESC) AS rn,
             CAST(COUNT(*) OVER bucket AS integer) AS "eventCount",
             MIN(CASE WHEN n."signatureValid" AND n."processedAt" IS NULL
                       AND (COALESCE(c.outcome, '') NOT IN ('EXTERNAL', 'RESOLVED', 'CARD_VALIDATION')
                            OR c."checkedAt" IS NULL OR n."createdAt" > c."checkedAt")
                      THEN n."createdAt" END) OVER bucket AS pending,
             MAX(n."processedAt") OVER bucket AS completed
      FROM notices n LEFT JOIN "MercadoPagoNoticeCheck" c ON c."paymentId" = n."paymentId"
      WINDOW bucket AS (PARTITION BY n."paymentId", CASE WHEN n."paymentId" IS NULL THEN n.id END)
    )
    SELECT id, "dedupeKey", "providerEventId", "requestId", "dataId", "eventType",
           action, "signatureValid", "createdAt", "eventCount",
           CASE WHEN pending IS NULL THEN completed END AS "processedAt",
           CASE WHEN outcome IN ('EXTERNAL', 'RESOLVED', 'CARD_VALIDATION')
                     AND ("checkedAt" IS NULL OR pending IS NOT NULL) THEN NULL
                ELSE outcome END AS outcome,
           CAST(COUNT(CASE WHEN "paymentId" IS NOT NULL AND pending < ${cutoff} THEN 1 END)
                OVER () AS integer) AS "stalledCount"
    FROM ranked WHERE rn = 1
    ORDER BY "createdAt" DESC, id DESC LIMIT 12
  `;
}

export async function getPaymentDiagnosticSnapshot(locale: AdminLocale = "pt-BR"): Promise<PaymentDiagnosticSnapshot> {
  const config = buildPaymentConfigDiagnostics();
  const [profile, recentPayments, recentWebhookEvents, counts] = await Promise.all([
    getStoreProfile(),
    prisma.payment.findMany({
      include: {
        order: { select: {
          orderNumber: true, status: true, totalCents: true,
          paymentReviewIssues: buyerPaymentAdjustmentSelect.paymentReviewIssues
        } },
        refund: orderRefundSelect
      },
      orderBy: { updatedAt: "desc" },
      take: 12
    }),
    recentNotices(),
    Promise.all([
      prisma.payment.count({ where: { provider: "MERCADO_PAGO" } }),
      prisma.payment.count({ where: { provider: "SIMULATED" } }),
      prisma.payment.count({ where: { status: "PENDING" } }),
      prisma.paymentWebhookEvent.count(),
      prisma.paymentWebhookEvent.count({ where: {
        signatureValid: false, dedupeKey: { startsWith: rejectedNoticePrefix }
      } }),
      prisma.paymentWebhookEvent.count({ where: {
        signatureValid: false, dedupeKey: { startsWith: legacyReceiptPrefix }
      } })
    ])
  ]);

  return {
    ...config,
    mercadoPagoMaxInstallments: configuredMercadoPagoInstallments(profile),
    recentPayments: recentPayments.map((payment) => ({
      id: payment.id,
      orderNumber: payment.order.orderNumber,
      orderStatus: payment.order.status,
      amountCents: payment.amountCents,
      provider: payment.provider,
      providerLabel: paymentProviderLabel(payment.provider),
      method: payment.method,
      methodLabel: paymentMethodLabel(payment.method),
      status: payment.status,
      confirmed: isPaymentConfirmed(payment.status, payment.paidAt, payment.providerStatus),
      statusLabel: paymentStatusLabel(payment.status),
      refund: orderRefundView({ ...payment.order, payment }, locale),
      providerPreferenceId: payment.providerPreferenceId,
      providerPaymentId: payment.providerPaymentId,
      providerExternalReference: payment.providerExternalReference,
      providerStatus: payment.providerStatus,
      providerStatusDetail: payment.providerStatusDetail,
      syncError: payment.syncError,
      lastWebhookAt: payment.lastWebhookAt,
      createdAt: payment.createdAt,
      updatedAt: payment.updatedAt
    })),
    recentWebhookEvents: recentWebhookEvents.map((event) => ({
      id: event.id,
      providerEventId: event.providerEventId,
      requestId: event.requestId,
      dataId: event.dataId,
      eventType: event.eventType,
      action: event.action,
      kind: event.outcome === "CARD_VALIDATION" ? "card_validation"
        : event.outcome === "EXTERNAL" ? "external"
        : event.outcome === "RESOLVED" ? "resolved" : noticeKind(event),
      eventCount: event.eventCount,
      outcome: event.outcome,
      signatureValid: event.signatureValid,
      processedAt: event.processedAt,
      createdAt: event.createdAt
    })),
    counts: {
      mercadoPagoPayments: counts[0],
      localPayments: counts[1],
      pendingPayments: counts[2],
      webhookEvents: counts[3],
      invalidWebhookSignatures: counts[4],
      legacyReceipts: counts[5],
      stalledWebhooks: recentWebhookEvents[0]?.stalledCount ?? 0
    }
  };
}
