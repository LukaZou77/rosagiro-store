import "server-only";

import type { AdminLocale } from "@/lib/admin-i18n";
import { buyerPaymentAdjustmentSelect } from "@/lib/buyer-payment-adjustment";
import { prisma } from "@/lib/db";
import { orderRefundSelect, orderRefundView } from "@/lib/order-refund-view";

// Populate only the already-authorized page, never query one payment per row.
export async function listOrderRefunds(ids: string[], locale: AdminLocale = "pt-BR") {
  const orders = ids.length ? await prisma.order.findMany({
    where: { id: { in: ids } },
    select: {
      id: true, totalCents: true,
      paymentReviewIssues: buyerPaymentAdjustmentSelect.paymentReviewIssues,
      payment: {
        select: {
          ...buyerPaymentAdjustmentSelect.payment.select,
          amountCents: true, providerStatusDetail: true, refund: orderRefundSelect
        }
      }
    }
  }) : [];
  return new Map(orders.map(order => [order.id, {
    paymentId: order.payment?.providerPaymentId,
    view: orderRefundView(order, locale)
  }]));
}
