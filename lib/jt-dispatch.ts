import { buyerPaymentAdjustmentSelect, deriveBuyerPaymentAdjustment } from "@/lib/buyer-payment-adjustment";
import { hasConsistentFreightTotal, jtFreightStatus } from "./freight-policy";
import { simulatedPaymentConfirmedStatus } from "@/lib/payments";
import type { Prisma } from "@/src/generated/prisma/client";

// Reuse the same settlement and adjustment evidence for dispatch and reporting.
export const jtSettlementSelect = {
  status: true, shippingQuoteStatus: true, shippingCents: true, totalCents: true,
  subtotalCents: true, discountCents: true, shippingQuoteSnapshot: true,
  payment: { select: { ...buyerPaymentAdjustmentSelect.payment.select, method: true, amountCents: true, providerStatusDetail: true } },
  paymentReviewIssues: {
    select: buyerPaymentAdjustmentSelect.paymentReviewIssues.select,
    where: { kind: { in: ["PAYMENT_DISPUTE", "AMOUNT_MISMATCH"] } } satisfies Prisma.PaymentReviewIssueWhereInput
  }
} as const satisfies Prisma.OrderSelect;

type Settlement = Prisma.OrderGetPayload<{ select: typeof jtSettlementSelect }>;

export function hasSettledJtFreight(order: Settlement, simulation = false) {
  const payment = order.payment;
  if (order.shippingQuoteStatus !== jtFreightStatus || !hasConsistentFreightTotal(order) ||
      order.shippingCents > order.totalCents || !["PAID", "FULFILLING", "SHIPPED"].includes(order.status) ||
      !payment || payment.status !== "PAID" || !payment.paidAt ||
      payment.providerStatusDetail === "partially_refunded" || deriveBuyerPaymentAdjustment(order)) return false;
  if (simulation) return payment.provider === "SIMULATED" && payment.method === "SIMULATED" &&
    payment.providerStatus === simulatedPaymentConfirmedStatus;
  if (payment.provider === "MERCADO_PAGO") return payment.providerStatus === "approved" && !!payment.providerPaymentId &&
    !payment.syncError?.startsWith("Valor Mercado Pago não confere:") &&
    !order.paymentReviewIssues.some(issue => issue.kind === "AMOUNT_MISMATCH" &&
      issue.providerPaymentId === payment.providerPaymentId);
  return payment.provider === "SIMULATED" && (
    (payment.method === "PIX" && payment.providerStatus === "manual_pix_confirmed") ||
    (payment.method === "SIMULATED" && payment.providerStatus === "manual_transfer_confirmed")
  );
}

// Only the versioned J&T handover form may mark an order shipped.
export function allowedJtStatusChange(current: string, next: string) {
  return next === current || next === "CANCELED" || (current === "PAID" && next === "FULFILLING");
}

type Revision = { version: number; trackingCode: string; actualCostCents: number | null };

// Revisions contain snapshots, not a handover timestamp. Only compare adjacent versions.
export function jtRevisionChanges(current: Revision, earlier?: Revision) {
  if (current.version === 1) return ["created"] as const;
  if (!earlier || earlier.version !== current.version - 1) return ["snapshot"] as const;
  const changes: ("tracking" | "added" | "cleared" | "corrected" | "status")[] = [];
  if (current.trackingCode !== earlier.trackingCode) changes.push("tracking");
  if (current.actualCostCents !== earlier.actualCostCents) {
    changes.push(current.actualCostCents === null ? "cleared" : earlier.actualCostCents === null ? "added" : "corrected");
  }
  if (!changes.length) changes.push("status");
  return changes;
}

export function readJtDispatch(form: FormData, previous: Pick<Revision, "version" | "actualCostCents"> | null) {
  if (["orderNumber", "orderId", "expectedStatus", "dispatchVersion", "trackingCode", "actualCost", "shipped", "clearCost"]
    .some(key => form.getAll(key).length > 1)) return { error: "stale" } as const;
  const version = form.get("dispatchVersion");
  if (version !== String(previous?.version ?? 0)) return { error: "stale" } as const;
  if (form.has("shipped") && (form.get("shipped") !== "1" ||
      !["PAID", "FULFILLING"].includes(String(form.get("expectedStatus"))))) return { error: "stale" } as const;
  if (form.has("clearCost") && (form.get("clearCost") !== "1" || previous?.actualCostCents == null)) return { error: "clear" } as const;
  const raw = String(form.get("trackingCode") ?? "").trim();
  if (!/^[a-zA-Z0-9][a-zA-Z0-9-]{2,118}[a-zA-Z0-9]$/.test(raw)) return { error: "tracking" } as const;
  const trackingCode = raw.toUpperCase();
  const cost = form.get("actualCost");
  if (typeof cost !== "string") return { error: "cost" } as const;
  const value = cost.trim();
  if (!value) {
    if (previous?.actualCostCents != null && form.get("clearCost") !== "1") return { error: "clear" } as const;
    return { trackingCode, actualCostCents: null } as const;
  }
  if (form.has("clearCost")) return { error: "clear" } as const;
  const match = /^(\d{1,8})(?:[,.](\d{1,2}))?$/.exec(value);
  if (!match) return { error: "cost" } as const;
  const actualCostCents = Number(match[1]) * 100 + Number((match[2] || "").padEnd(2, "0"));
  if (actualCostCents < 1 || actualCostCents > 2147483647) return { error: "cost" } as const;
  return { trackingCode, actualCostCents } as const;
}
