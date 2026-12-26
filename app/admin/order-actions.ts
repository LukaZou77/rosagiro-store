"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { orderDetailFeedbackPath, orderListReturnPath } from "@/lib/admin-order-navigation";
import { prisma } from "@/lib/db";
import { allowedJtStatusChange, hasSettledJtFreight, jtSettlementSelect } from "@/lib/jt-dispatch";
import { jtDispatchAccess } from "@/lib/jt-dispatch-access";
import { canUpdateOrderStatus, orderStatuses } from "@/lib/order-fulfillment";
import { validateFulfillmentProgress } from "@/lib/order-fulfillment-progress";
import { markOrderPaid, OrderError } from "@/lib/orders";
import { isPaymentConfirmed } from "@/lib/payments";
import { recordCreatedOrderProductMetrics } from "@/lib/product-daily-metrics";
import type { OrderStatus } from "@/src/generated/prisma/client";

function orderDetailLoginReturnPath(detailPath: string, returnTo: FormDataEntryValue | null) {
  const listPath = orderListReturnPath(returnTo);
  return listPath === "/admin/pedidos" ? detailPath : `${detailPath}?${new URLSearchParams({ returnTo: listPath })}`;
}

export async function updateOrderStatusAction(formData: FormData) {
  const orderNumber = String(formData.get("orderNumber") || "").trim();
  const detailPath = `/admin/pedidos/${encodeURIComponent(orderNumber)}`;
  const returnTo = formData.get("returnTo");
  await requireAdmin(orderNumber ? orderDetailLoginReturnPath(detailPath, returnTo) : "/admin/pedidos");

  const status = String(formData.get("status") || "") as OrderStatus;
  if (!orderNumber || !orderStatuses.includes(status)) {
    redirect("/admin/pedidos?error=1");
  }
  const hasShipment = formData.has("fulfillmentCarrier") || formData.has("trackingCode");
  const fulfillmentCarrier = String(formData.get("fulfillmentCarrier") || "").trim();
  const trackingCode = String(formData.get("trackingCode") || "").trim();
  if (hasShipment && (Boolean(fulfillmentCarrier) !== Boolean(trackingCode) || fulfillmentCarrier.length > 100 || trackingCode.length > 120)) {
    redirect(orderDetailFeedbackPath(detailPath, "error", "Preencha a transportadora e o código de rastreio. / 请同时填写快递公司和物流单号。", returnTo));
  }

  const update = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Order" WHERE "orderNumber" = ${orderNumber} FOR UPDATE`;
    const current = await tx.order.findUnique({
      where: { orderNumber },
      select: { ...jtSettlementSelect, id: true, paymentReviewIssues: false }
    });
    if (!current) return { error: "Pedido não encontrado. / 未找到订单。" } as const;
    const jt = current.shippingQuoteStatus === "JT_QUOTED";
    // Read the second relation sequentially on this transaction connection.
    const paymentReviewIssues = jt && current.payment?.provider === "MERCADO_PAGO"
      ? await tx.paymentReviewIssue.findMany({
        select: jtSettlementSelect.paymentReviewIssues.select,
        where: { orderId: current.id, ...jtSettlementSelect.paymentReviewIssues.where }
      }) : [];
    const confirmed = jt ? hasSettledJtFreight({ ...current, paymentReviewIssues }, jtDispatchAccess().simulation)
      : isPaymentConfirmed(current.payment?.status, current.payment?.paidAt, current.payment?.providerStatus);
    if (jt && (hasShipment || formData.get("expectedStatus") !== current.status ||
      !allowedJtStatusChange(current.status, status))) {
      return { error: "Confira o pedido e o rastreio na seção J&T. / 请核对订单和 J&T 运单记录。" } as const;
    }
    if (!canUpdateOrderStatus(current.status, status, confirmed)) {
      return { error: "Status incompatível com o pagamento. Confira o pagamento antes de seguir. / 状态与付款记录不符，请先核对款项。" } as const;
    }
    await tx.order.update({
      where: { id: current.id },
      data: {
        status,
        ...(hasShipment ? { fulfillmentCarrier: fulfillmentCarrier || null, trackingCode: trackingCode || null } : {})
      }
    });
    return { current } as const;
  });
  if ("error" in update) redirect(orderDetailFeedbackPath(detailPath, "error", update.error || "", returnTo));

  const nextCanceled = status === "CANCELED";
  if (nextCanceled !== (update.current.status === "CANCELED")) {
    await recordCreatedOrderProductMetrics(update.current.id, nextCanceled ? -1 : 1).catch(() => undefined);
  }
  revalidatePath("/admin");
  revalidatePath("/admin/pedidos");
  revalidatePath("/admin/frete");
  revalidatePath(detailPath);
  revalidatePath(`/pedido/${encodeURIComponent(orderNumber)}`);
  if (formData.get("detail") === "1") redirect(orderDetailFeedbackPath(detailPath, "saved", "1", returnTo));
}

export async function updateFulfillmentProgressAction(formData: FormData) {
  const orderNumber = String(formData.get("orderNumber") || "").trim();
  const detailPath = `/admin/pedidos/${encodeURIComponent(orderNumber)}`;
  const returnTo = formData.get("returnTo");
  await requireAdmin(orderNumber ? orderDetailLoginReturnPath(detailPath, returnTo) : "/admin/pedidos");
  if (!orderNumber) redirect("/admin/pedidos?error=1");

  const error = await prisma.$transaction(async (tx) => {
    // Shipment and cancellation acquire this same order lock.
    await tx.$queryRaw`SELECT id FROM "Order" WHERE "orderNumber" = ${orderNumber} FOR UPDATE`;
    const current = await tx.order.findUnique({
      where: { orderNumber },
      select: {
        status: true,
        shippingQuoteStatus: true,
        stockCheckStatus: true,
        separateFreightProgress: true,
        separateFreightQuotedCents: true,
        fulfillmentProgressVersion: true
      }
    });
    if (!current) return "Pedido não encontrado. / 未找到订单。";

    const result = validateFulfillmentProgress(current, formData);
    if ("error" in result) return result.error;
    if (result.changed) {
      await tx.order.update({
        where: { orderNumber },
        data: { ...result.data, fulfillmentProgressVersion: { increment: 1 } }
      });
    }
    return null;
  });

  if (error) redirect(orderDetailFeedbackPath(detailPath, "error", error, returnTo));
  revalidatePath(detailPath);
  revalidatePath(`/pedido/${encodeURIComponent(orderNumber)}`);
  redirect(orderDetailFeedbackPath(detailPath, "saved", "1", returnTo));
}

export async function confirmManualOrderPaymentAction(formData: FormData) {
  const orderNumber = String(formData.get("orderNumber") || "").trim();
  const detailPath = `/admin/pedidos/${encodeURIComponent(orderNumber)}`;
  const returnTo = formData.get("returnTo");
  await requireAdmin(orderNumber ? orderDetailLoginReturnPath(detailPath, returnTo) : "/admin/pedidos");
  if (!orderNumber) redirect("/admin/pedidos?error=1");

  try {
    await markOrderPaid(orderNumber, { source: "manual" });
  } catch (error) {
    const message = error instanceof OrderError ? error.message : "Não foi possível confirmar o recebimento.";
    redirect(orderDetailFeedbackPath(detailPath, "error", message, returnTo));
  }

  revalidatePath("/admin");
  revalidatePath("/admin/pedidos");
  revalidatePath("/admin/pagamentos");
  revalidatePath(detailPath);
  revalidatePath(`/pedido/${encodeURIComponent(orderNumber)}`);
  revalidatePath(`/pagamento-simulado/${encodeURIComponent(orderNumber)}`);
  redirect(orderDetailFeedbackPath(detailPath, "saved", "1", returnTo));
}
