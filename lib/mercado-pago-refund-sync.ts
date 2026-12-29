import "server-only";
import { prisma } from "@/lib/db";
import { mercadoPagoConfig } from "@/lib/mercado-pago";
import { mpId } from "@/lib/mercado-pago-notice-check";
import {
  preservesConfirmedRefunds, readRefundEvidence, refundIdentityMatches, type VerifiedRefund
} from "@/lib/mercado-pago-refund-evidence";
import { Prisma } from "@/src/generated/prisma/client";

type Candidate = {
  id: string; orderId: string; orderNumber: string; providerPaymentId: string;
  paidCents: number; collectorId: string; issue: string | null; hasSignal: boolean;
  checkedAt: Date | null;
};
const minute = 60_000;
const day = 1440 * minute;
const disputes = new Set(["charged_back", "in_mediation"]);

// The normal callback has already verified the signature and stored the issue.
// Include pre-queue legacy notices, and rotate a small daily sample for lost
// callbacks. No lookup is driven by an order number supplied by a visitor.
function candidates(only?: string) {
  const now = new Date();
  const slot = Math.floor(+now / (15 * minute)) % 96;
  return prisma.$queryRaw<Candidate[]>(Prisma.sql`
    WITH settled AS (
      SELECT p.id, p."orderId", o."orderNumber", p."providerPaymentId", p."amountCents" AS "paidCents",
        p."providerPayload"->>'collector_id' AS "collectorId", p."paidAt",
        CASE
          WHEN 'refunded' IN (i."providerStatus", p."providerStatus") OR p."syncError" = 'Mercado Pago retornou refunded.' THEN 'refunded'
          WHEN 'charged_back' IN (i."providerStatus", p."providerStatus") OR p."syncError" = 'Mercado Pago retornou charged_back.' THEN 'charged_back'
          WHEN 'in_mediation' IN (i."providerStatus", p."providerStatus") OR p."syncError" = 'Mercado Pago retornou in_mediation.' THEN 'in_mediation'
          WHEN p."providerStatusDetail" = 'partially_refunded' THEN 'approved' ELSE i."providerStatus" END AS issue,
        i.id IS NOT NULL OR r."paymentId" IS NOT NULL AS recorded,
        greatest(i."lastSeenAt", p."lastWebhookAt") AS notice, r."checkedAt", r."nextCheckAt"
      FROM "Payment" p JOIN "Order" o ON o.id=p."orderId"
      LEFT JOIN "PaymentReviewIssue" i ON i."orderId"=o.id AND i."providerPaymentId"=p."providerPaymentId"
        AND i.kind='PAYMENT_DISPUTE'
      LEFT JOIN "PaymentRefund" r ON r."paymentId"=p.id
      WHERE p.provider='MERCADO_PAGO' AND p.status='PAID' AND p."paidAt" IS NOT NULL
        AND p."providerPaymentId" ~ '^[1-9][0-9]{0,29}$' AND p."providerExternalReference"=o."orderNumber"
        AND p."amountCents"=o."totalCents" AND p."amountCents">0
        AND p."providerPayload"->>'id'=p."providerPaymentId" AND p."providerPayload"->>'external_reference'=o."orderNumber"
        AND p."providerPayload"->>'currency_id'='BRL' AND p."providerPayload"->>'live_mode'='true'
        AND p."providerPayload"->>'captured'='true' AND p."providerPayload"->>'status'='approved'
        ${only ? Prisma.sql`AND p."providerPaymentId"=${only}` : Prisma.empty}
    )
    SELECT *, (recorded OR issue IS NOT NULL) AS "hasSignal" FROM settled
    WHERE ((recorded OR issue IS NOT NULL) AND ("checkedAt" IS NULL OR notice>"checkedAt" OR "nextCheckAt"<=${now}))
      ${only ? Prisma.empty : Prisma.sql`OR (NOT recorded AND issue IS NULL
        AND "paidAt">=${new Date(+now - 180 * day)} AND "paidAt"<${new Date(+now - day)}
        AND abs(hashtext(id)::bigint) % 96 = ${slot})`}
    ORDER BY "hasSignal" DESC, "checkedAt" ASC NULLS FIRST, md5(id || ${now.toISOString().slice(0, 10)}) LIMIT 16
  `);
}

function nextCheck(now: Date, state: string, attempts: number) {
  if (state === "FULL" || state === "NONE") return null;
  const delay = state === "PARTIAL" ? day : Math.min(day, 15 * minute * 2 ** Math.min(attempts, 7));
  return new Date(+now + delay);
}

// All remote I/O finishes before acquiring the same order lock used by the
// webhook. A stale worker can never roll back a newer snapshot or settlement.
async function publish(row: Candidate, observation: VerifiedRefund | null, started: Date, reason: string | null) {
  if (!row.hasSignal && (!observation || observation.state === "NONE")) return;
  await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id=${row.orderId} FOR UPDATE`;
    const current = await tx.payment.findUnique({
      where: { id: row.id },
      select: {
        provider: true, providerPaymentId: true, providerExternalReference: true, status: true,
        paidAt: true, amountCents: true, refund: true, orderId: true,
        order: { select: { orderNumber: true, totalCents: true } }
      }
    });
    if (current?.provider !== "MERCADO_PAGO" || current.orderId !== row.orderId ||
        current.status !== "PAID" || !current.paidAt || current.providerPaymentId !== row.providerPaymentId ||
        current.amountCents !== row.paidCents || current.order.totalCents !== row.paidCents ||
        current.providerExternalReference !== row.orderNumber || current.order.orderNumber !== row.orderNumber) return;
    const prior = current.refund;
    if (prior && (prior.providerPaymentId !== row.providerPaymentId || prior.paidCents !== row.paidCents ||
        prior.checkedAt.getTime() !== row.checkedAt?.getTime())) return;
    const key = { orderId: row.orderId, kind: "PAYMENT_DISPUTE" as const, providerPaymentId: row.providerPaymentId };
    const issue = await tx.paymentReviewIssue.findUnique({ where: { orderId_kind_providerPaymentId: key } });
    if (issue && issue.lastSeenAt > started) return;
    if (observation && ((prior && !preservesConfirmedRefunds(prior, observation)) ||
        (row.issue === "refunded" && observation.state !== "FULL") ||
        (observation.state === "NONE" && (issue || row.hasSignal)))) {
      observation = null;
      reason = "EVIDENCE_CHANGED";
    }
    const contested = observation?.state === "DISPUTE" || disputes.has(row.issue ?? "") ||
      disputes.has(issue?.providerStatus ?? "") || prior?.state === "DISPUTE";
    if (contested && observation?.state !== "FULL") {
      observation = null;
      reason = "DISPUTED_PAYMENT";
    }
    const state = contested && observation?.state !== "FULL" ? "DISPUTE" : observation?.state ?? "REVIEW";
    const attempts = prior?.state === state ? Math.min(prior.attempts + 1, 10) : 0;
    const values = {
      state, checkedAt: started, nextCheckAt: nextCheck(started, state, attempts), attempts, reason,
      ...(observation ? {
        refundedCents: observation.refundedCents, pendingCents: observation.pendingCents,
        refunds: observation.refunds, verifiedAt: started
      } : { pendingCents: 0 })
    };
    // If a callback was lost, retain the same existing manual-review hold.
    // Neither the original payment nor any order, stock or shipping row is changed.
    if (!issue && (state === "DISPUTE" || (observation && observation.state !== "NONE")) && !row.issue) {
      await tx.paymentReviewIssue.create({ data: {
        ...key, expectedCents: row.paidCents, observedCents: row.paidCents,
        providerStatus: state === "FULL" ? "refunded" : state === "DISPUTE" ? "in_mediation" : "approved"
      } });
    }
    await tx.paymentRefund.upsert({
      where: { paymentId: row.id },
      create: { ...values, paymentId: row.id, providerPaymentId: row.providerPaymentId, paidCents: row.paidCents },
      update: values
    });
    if (!observation) console.warn("mp.refunds.review", reason);
  });
}

// Read-only provider client: no POST/PUT, no user URLs, no automatic refunds.
export async function syncMercadoPagoRefunds(only?: string) {
  if (only !== undefined && !mpId(only)) return;
  const config = mercadoPagoConfig();
  if (config.mode !== "mercado_pago_live") return;
  const started = new Date();
  const rows = await candidates(only);
  if (!rows.length) return;
  const signal = AbortSignal.timeout(only ? 8000 : 16000);
  const get = async (path: string): Promise<unknown> => {
    const response = await fetch("https://api.mercadopago.com" + path, {
      method: "GET", headers: { Authorization: "Bearer " + config.accessToken },
      redirect: "error", cache: "no-store", signal
    });
    if (!response.ok) throw new Error("refund lookup unavailable");
    return response.json();
  };
  const profile = await get("/users/me") as { id?: unknown };
  const collector = mpId(profile?.id);
  if (!collector) throw new Error("unverified recipient");
  async function worker() {
    while (!signal.aborted && rows.length) {
      const row = rows.shift()!;
      try {
        if (!mpId(row.providerPaymentId) || row.collectorId !== collector) {
          await publish(row, null, started, "MERCHANT_MISMATCH");
          continue;
        }
        const path = "/v1/payments/" + row.providerPaymentId;
        const detail = await get(path);
        if (!refundIdentityMatches(detail, row)) {
          await publish(row, null, started, "IDENTITY_MISMATCH");
          continue;
        }
        if (!row.hasSignal && detail.status === "approved" && detail.status_detail === "accredited" &&
            detail.transaction_amount_refunded === 0 && Array.isArray(detail.refunds) && !detail.refunds.length) continue;
        const result = readRefundEvidence(row, detail, await get(path + "/refunds"));
        await publish(row, result, started, result ? null : "REFUND_MISMATCH");
      } catch {
        console.warn("mp.refunds.lookup_failed");
        // A provider outage must not erase the most recent verified amounts.
        if (row.hasSignal) {
          await publish(row, null, started, "UNAVAILABLE").catch(() => console.error("mp.refunds.storage_failed"));
        }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(rows.length, 3) }, () => worker()));
}
