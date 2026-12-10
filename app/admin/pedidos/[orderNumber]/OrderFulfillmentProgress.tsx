"use client";

import { useState } from "react";
import { updateFulfillmentProgressAction } from "@/app/admin/order-actions";
import { useAdminLanguage } from "@/components/AdminLanguageProvider";
import { AdminProductSubmitButton } from "@/components/AdminProductSubmitButton";
import { money } from "@/lib/money";
import type { OrderStockCheckStatus, SeparateFreightProgress } from "@/src/generated/prisma/client";
import styles from "./fulfillment-progress.module.css";

type Props = {
  orderNumber: string;
  returnTo: string;
  version: number;
  stockStatus: OrderStockCheckStatus;
  freightProgress: SeparateFreightProgress | null;
  quotedCents: number | null;
  readOnly: boolean;
};

export function OrderFulfillmentProgress({ orderNumber, returnTo, version, stockStatus, freightProgress, quotedCents, readOnly }: Props) {
  const { t } = useAdminLanguage();
  const initialAmount = quotedCents === null ? "" : (quotedCents / 100).toFixed(2).replace(".", ",");
  const [progress, setProgress] = useState(freightProgress);
  const [amount, setAmount] = useState(initialAmount);
  const stockLabels: Record<OrderStockCheckStatus, string> = {
    PENDING: t("Aguardando conferência", "待确认库存"),
    CONFIRMED: t("Disponibilidade confirmada", "库存已确认"),
    ACTION_REQUIRED: t("Pendência a resolver", "库存异常待处理")
  };
  const freightLabels: Record<SeparateFreightProgress, string> = {
    AWAITING_QUOTE: t("Aguardando cotação", "待核算运费"),
    QUOTED: t("Valor informado ao cliente", "已告知客户报价"),
    APPROVED: t("Valor aprovado pelo cliente", "客户已确认运费"),
    PAID: t("Recebimento do frete conferido", "已核实运费到账"),
    NOT_REQUIRED: t("Sem cobrança de frete", "无需收取运费")
  };
  const stockLabel = t("Disponibilidade dos itens", "商品库存状态");
  const freightLabel = t("Frete cobrado à parte", "单独收取的运费");
  const amountLabel = t("Valor cotado (R$)", "运费报价（R$）");
  const paid = freightProgress === "PAID";
  const needsAmount = progress === "QUOTED" || progress === "APPROVED" || progress === "PAID";
  const freightSummary = freightProgress && (
    <>
      <div>
        <span>{freightLabel}</span>
        <strong>{readOnly && freightProgress === "AWAITING_QUOTE"
          ? t("Sem cotação registrada", "未记录运费报价")
          : freightLabels[freightProgress]}</strong>
      </div>
      {quotedCents === null ? null : (
        <div>
          <span>{amountLabel}</span>
          <strong>{money(quotedCents)}</strong>
        </div>
      )}
    </>
  );

  return (
    <section className={`cart-panel ${styles.progress}`} aria-labelledby="order-fulfillment-heading">
      <h2 id="order-fulfillment-heading">
        {freightProgress ? t("Conferência de estoque e frete", "库存确认和运费进度") : t("Conferência de estoque", "库存确认")}
      </h2>
      {readOnly ? (
        <div className="summary-block">
          <div>
            <span>{stockLabel}</span>
            <strong>{stockStatus === "PENDING"
              ? t("Sem conferência registrada", "未记录库存核对")
              : stockLabels[stockStatus]}</strong>
          </div>
          {freightSummary}
        </div>
      ) : (
        <>
          {freightProgress ? (
            <p>{t(
              "Registro manual. Envie a cotação e combine o pagamento fora do site pelo atendimento.",
              "人工记录。请通过客服发送运费报价，并与客户约定在网站外付款。"
            )}</p>
          ) : null}
          <form action={updateFulfillmentProgressAction} className="admin-form-grid">
            <input type="hidden" name="orderNumber" value={orderNumber} />
            <input type="hidden" name="returnTo" value={returnTo} />
            <input type="hidden" name="fulfillmentProgressVersion" value={version} />
            <label>
              {stockLabel}
              <select name="stockCheckStatus" defaultValue={stockStatus}>
                {Object.entries(stockLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            {paid ? (
              <>
                <input type="hidden" name="separateFreightProgress" value={freightProgress} />
                <input type="hidden" name="separateFreightQuotedAmount" value={initialAmount} />
                <div className="summary-block admin-form-span-2">{freightSummary}</div>
              </>
            ) : progress ? (
              <>
                <label>
                  {freightLabel}
                  <select
                    name="separateFreightProgress"
                    value={progress}
                    onChange={(event) => setProgress(event.currentTarget.value as SeparateFreightProgress)}
                  >
                    {Object.entries(freightLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
                {needsAmount ? (
                  <label>
                    {amountLabel}
                    <input
                      name="separateFreightQuotedAmount"
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      maxLength={11}
                      pattern="[0-9]{1,8}([,.][0-9]{1,2})?"
                      placeholder="49,90"
                      value={amount}
                      onChange={(event) => setAmount(event.currentTarget.value)}
                      required
                      aria-describedby={freightProgress === "APPROVED" ? "order-freight-requote-hint" : undefined}
                    />
                  </label>
                ) : null}
                {freightProgress === "APPROVED" ? (
                  <small id="order-freight-requote-hint" className="admin-form-span-2">{t(
                    "Se o valor aprovado mudar, informe a nova cotação ao cliente e selecione “Valor informado ao cliente”.",
                    "已确认的报价如有变化，请将新报价告知客户，然后选择“已告知客户报价”。"
                  )}</small>
                ) : null}
              </>
            ) : null}
            <div className="admin-form-actions admin-form-span-2">
              <AdminProductSubmitButton label={t("Salvar conferência", "保存确认进度")} className="button primary" />
            </div>
          </form>
        </>
      )}
    </section>
  );
}
