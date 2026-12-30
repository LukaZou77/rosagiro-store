"use client";

import { useState, type FormEvent } from "react";
import { useAdminLanguage } from "@/components/AdminLanguageProvider";
import { formatCep } from "@/lib/cep";
import { formatAdminDateTime } from "@/lib/date-format";
import { money } from "@/lib/money";
import { MAX_WHOLESALE_ORDER_TOTAL_CENTS } from "@/lib/wholesale-order";
import { saveProposalFreight } from "./actions";
import type { HistoryProps } from "./ProposalHistory";
import styles from "./proposals.module.css";

type FreightProps = {
  row: HistoryProps["proposals"][number];
  now: number;
  busy: boolean;
  setBusy: (token: string) => void;
};

function freightCents(value: string) {
  const parts = /^(\d{1,8})(?:[.,](\d{1,2}))?$/.exec(value.trim());
  return parts ? Number(parts[1]) * 100 + Number((parts[2] ?? "").padEnd(2, "0")) : 0;
}

export function ProposalFreight({ row, now, busy, setBusy }: FreightProps) {
  const { locale, t } = useAdminLanguage();
  const saved = row.manualFreight;
  const expired = saved && saved.validUntil.getTime() <= now;
  const [draft, setDraft] = useState<{ cep: string; price: string; days: string } | null>(null);
  const [message, setMessage] = useState("");
  const fields = draft ?? {
    cep: saved ? formatCep(saved.cep) : "",
    price: saved ? (saved.freteCentavos / 100).toFixed(2).replace(".", ",") : "",
    days: saved ? String(saved.prazoDias) : ""
  };
  const cep = fields.cep.trim().replace(/^(\d{5})-(\d{3})$/, "$1$2");
  const freteCentavos = freightCents(fields.price);
  const prazoDias = Number(fields.days);
  const total = row.subtotalCents + freteCentavos;
  const validCep = /^\d{8}$/.test(cep) && cep !== "00000000";
  const validPrice = freteCentavos > 0 && total <= MAX_WHOLESALE_ORDER_TOTAL_CENTS;
  const validDays = /^\d{1,3}$/.test(fields.days.trim()) && prazoDias >= 1 && prazoDias <= 365;
  const valid = validCep && validPrice && validDays;
  const daysLabel = (days: number) => days + t(days === 1 ? " dia" : " dias", " 天");

  function edit(key: keyof typeof fields, value: string) {
    setDraft({ ...fields, [key]: value });
    setMessage("");
  }

  async function submit(remove: boolean) {
    if (busy || (!remove && !valid) || (remove && !saved)) return;
    const prompt = remove
      ? t("Remover o frete manual e voltar ao cálculo automático da J&T e às opções como retirada?", "撤销人工运费，恢复 J&T 自动试算及自提等选项？")
      : [
          t("Confirma que verificou o frete do pedido inteiro e o prazo com a J&T?", "确认已人工核实 J&T 整单运费和时效？"),
          "CEP " + formatCep(cep) + " · " + money(freteCentavos) + " · " + daysLabel(prazoDias),
          t("Produtos + frete", "商品含运费合计") + " " + money(total)
        ].join("\n");
    if (!window.confirm(prompt)) return;
    setBusy(row.token);
    setMessage("");
    try {
      const changed = await saveProposalFreight(row.token, remove ? null : { cep, freteCentavos, prazoDias }, true);
      if (!changed) {
        setMessage(t("Não foi possível alterar o frete. Confira os dados e o status do link.", "未能修改运费，请核对输入和链接状态。"));
        return;
      }
      setDraft(null);
      setMessage(remove
        ? t("Cálculo automático restaurado. Peça ao cliente que atualize a página.", "已恢复自动试算，请让客户刷新页面。")
        : t("Frete salvo. Peça ao cliente que atualize a página.", "已保存人工运费，请让客户刷新页面。"));
    } catch {
      setMessage(t("Atualize a página para confirmar o resultado antes de tentar de novo.", "未能确认保存结果，请刷新核对后再试。"));
    } finally {
      setBusy("");
    }
  }

  function save(event: FormEvent) {
    event.preventDefault();
    void submit(false);
  }

  return (
    <details className={styles.freight}>
      <summary>
        <strong>{t("Confirmar frete J&T manualmente", "人工确认 J&T 运费")}</strong>
        {saved && <span className={expired ? styles.preview : styles.enabled}>
          CEP {formatCep(saved.cep)} · {money(saved.freteCentavos)} · {daysLabel(saved.prazoDias)} ·{" "}
          {expired ? t("Expirou em", "已过期") : t("Válido até", "有效期至")}{" "}
          {formatAdminDateTime(saved.validUntil, "", locale)} ({t("São Paulo", "圣保罗")})
        </span>}
      </summary>
      <form className={styles.freightForm} onSubmit={save}>
        <p>{t("Com frete manual, este link aceita apenas entrega pela J&T no CEP informado. Para oferecer retirada ou outras opções, volte ao cálculo automático.",
          "设置人工运费后，此链接仅支持 J&T 配送至指定 CEP。恢复自动试算后，客户才能选择自提等其他方式。")}</p>
        <p>{t("O valor vale por até 2 horas, sem passar da meia-noite de São Paulo. Salvar não libera o pagamento. Peça ao cliente que atualize a página.",
          "运费最长有效 2 小时，最迟到圣保罗当天结束。保存不会自动开放付款，请让客户刷新页面。")}</p>
        {expired && <strong>{t("Frete vencido. Confira e atualize o valor e o prazo ou volte ao cálculo automático.",
          "人工运费已过期，请重新核实并更新运费和时效，或恢复自动试算。")}</strong>}
        <div className={styles.freightInputs}>
          <label>CEP
            <input required autoComplete="off" inputMode="numeric" placeholder="00000-000" value={fields.cep}
              disabled={busy} onChange={e => edit("cep", e.target.value)} />
            {fields.cep && !validCep && <span>{t("Informe um CEP válido de 8 dígitos.", "请输入有效的 8 位 CEP。")}</span>}
          </label>
          <label>{t("Frete do pedido (R$)", "整单运费（R$）")}
            <input required autoComplete="off" inputMode="decimal" placeholder="0,00" value={fields.price}
              disabled={busy} onChange={e => edit("price", e.target.value)} />
            {fields.price && !validPrice && <span>{total > MAX_WHOLESALE_ORDER_TOTAL_CENTS
              ? t("Total acima do limite.", "合计超过订单上限。")
              : t("Valor positivo com até 2 casas decimais.", "请输入正数，最多两位小数。")}</span>}
          </label>
          <label>{t("Prazo em dias", "配送时效（天）")}
            <input required autoComplete="off" inputMode="numeric" placeholder="1–365" value={fields.days}
              disabled={busy} onChange={e => edit("days", e.target.value)} />
            {fields.days && !validDays && <span>{t("Use um número inteiro de 1 a 365.", "请输入 1 至 365 的整数。")}</span>}
          </label>
        </div>
        <div className={styles.between}>
          <span aria-live="polite">
            {t("Produtos + frete", "商品 + 运费")} · {money(row.subtotalCents)} + {validPrice ? money(freteCentavos) : "—"} ={" "}
            <strong>{validPrice ? money(total) : "—"}</strong>
          </span>
          <div className={styles.row}>
            {saved && <button className="button secondary" type="button" disabled={busy} onClick={() => submit(true)}>
              {t("Voltar ao cálculo automático", "撤销人工运费并恢复自动试算")}
            </button>}
            <button className="button primary" type="submit" disabled={busy || !valid}>
              {saved ? t("Atualizar frete", "更新人工运费") : t("Salvar frete", "保存人工运费")}
            </button>
          </div>
        </div>
        {message && <strong role="status">{message}</strong>}
      </form>
    </details>
  );
}
