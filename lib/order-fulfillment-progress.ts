import { isSeparateFreight } from "@/lib/freight-policy";
import type { OrderStockCheckStatus, OrderStatus, SeparateFreightProgress } from "@/src/generated/prisma/client";

const stockCheckStatuses = ["PENDING", "CONFIRMED", "ACTION_REQUIRED"] as const;
const separateFreightProgressOptions = ["AWAITING_QUOTE", "QUOTED", "APPROVED", "PAID", "NOT_REQUIRED"] as const;
const postgresIntegerMax = 2_147_483_647;

type FulfillmentProgress = {
  stockCheckStatus: OrderStockCheckStatus;
  separateFreightProgress: SeparateFreightProgress;
  separateFreightQuotedCents: number | null;
};

type CurrentOrder = FulfillmentProgress & {
  status: OrderStatus;
  shippingQuoteStatus: string;
  fulfillmentProgressVersion: number;
};

function matchOption<T extends string>(value: FormDataEntryValue | null, options: readonly T[]) {
  return options.find((option) => option === value);
}

function parseFreightAmount(value: FormDataEntryValue | null) {
  if (typeof value !== "string") return null;
  const decimal = /^(\d{1,8})(?:[,.](\d{1,2}))?$/.exec(value.trim());
  if (!decimal) return null;
  const cents = Number(decimal[1]) * 100 + Number((decimal[2] ?? "").padEnd(2, "0"));
  return cents > 0 && cents <= postgresIntegerMax ? cents : null;
}

export function canEditFulfillmentProgress(status: OrderStatus) {
  return status !== "SHIPPED" && status !== "CANCELED";
}

export function validateFulfillmentProgress(current: CurrentOrder, submitted: FormData) {
  if (!canEditFulfillmentProgress(current.status)) {
    return { error: "Este pedido já foi enviado ou cancelado. / 此订单已发货或已取消。" } as const;
  }

  const version = submitted.get("fulfillmentProgressVersion");
  if (version !== String(current.fulfillmentProgressVersion)) {
    return { error: "Outro atendimento atualizou este pedido. Confira os dados e tente novamente. / 订单已有新记录，请核对后重试。" } as const;
  }

  const stockCheckStatus = matchOption(submitted.get("stockCheckStatus"), stockCheckStatuses);
  if (!stockCheckStatus) return { error: "Informe a situação da conferência de estoque. / 请选择库存核对状态。" } as const;

  // Historical orders with a different freight policy keep all of their freight data.
  if (!isSeparateFreight(current)) return { data: { stockCheckStatus }, changed: stockCheckStatus !== current.stockCheckStatus } as const;

  const progress = matchOption(submitted.get("separateFreightProgress"), separateFreightProgressOptions);
  if (!progress) return { error: "Informe a situação do frete. / 请选择运费状态。" } as const;

  const requiresAmount = progress === "QUOTED" || progress === "APPROVED" || progress === "PAID";
  const amount = requiresAmount ? parseFreightAmount(submitted.get("separateFreightQuotedAmount")) : null;
  if (requiresAmount && amount === null) {
    return { error: "Informe um valor de frete maior que zero. Exemplo: 58,13. / 请填写大于零的运费，例如 58,13。" } as const;
  }

  if (current.separateFreightProgress === "PAID" && (progress !== "PAID" || amount !== current.separateFreightQuotedCents)) {
    return { error: "O frete já consta como pago. Confira com o financeiro antes de corrigir. / 运费已登记为已付，请先与财务核对。" } as const;
  }
  if (
    current.separateFreightProgress === "APPROVED" &&
    (progress === "APPROVED" || progress === "PAID") &&
    amount !== current.separateFreightQuotedCents
  ) {
    return { error: "Registre o novo valor como cotado e peça uma nova aprovação. / 运费变更后，请重新报价并请客户确认。" } as const;
  }

  return {
    data: { stockCheckStatus, separateFreightProgress: progress, separateFreightQuotedCents: amount },
    changed: current.stockCheckStatus !== stockCheckStatus ||
      current.separateFreightProgress !== progress || current.separateFreightQuotedCents !== amount
  } as const;
}
