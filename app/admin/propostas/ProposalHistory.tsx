"use client";

import { useEffect, useState } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";
import { useAdminLanguage } from "@/components/AdminLanguageProvider";
import { formatAdminDateTime } from "@/lib/date-format";
import { money } from "@/lib/money";
import type { listProposals } from "@/lib/proposal-store";
import { updateProposalStatus } from "./actions";
import { ProposalFreight } from "./ProposalFreight";
import styles from "./proposals.module.css";

export type HistoryProps = {
  proposals: Awaited<ReturnType<typeof listProposals>>;
  initialTime: number;
};

export function ProposalHistory({ proposals, initialTime, created }: HistoryProps & { created: string }) {
  const { locale, t } = useAdminLanguage();
  const [time, setTime] = useState(initialTime);
  const [busy, setBusy] = useState("");
  const [copied, setCopied] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const timer = window.setInterval(() => setTime(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(""), 2500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  async function copy(token: string) {
    const url = new URL("/proposta#" + token, window.location.origin).href;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(token);
    } catch {
      window.prompt(t("Copie este link", "请手动复制完整链接"), url);
    }
  }

  async function change(token: string, action: "enable" | "revoke", subtotal: number) {
    const message = action === "enable"
      ? t("Conferiu preços, quantidades e estoque? Liberar o pagamento desta lista de ", "已核对价格、件数和库存，确认开放这份清单的付款？商品小计 ") + money(subtotal)
      : t("Revogar este link de forma permanente? ", "确定永久撤销这份清单的链接？商品小计 ") + money(subtotal);
    if (busy || !window.confirm(message)) return;
    setBusy(token);
    setNotice("");
    try {
      const changed = await updateProposalStatus(token, action, true);
      setNotice(changed
        ? action === "enable" ? t("Pagamento liberado.", "已开放付款。") : t("Link revogado.", "链接已撤销。")
        : t("O link não pode mais ser alterado. Confira o status.", "链接状态已变化，无法执行该操作。"));
    } catch {
      setNotice(t("Não foi possível confirmar a alteração. Atualize a página antes de tentar de novo.", "未能确认操作结果，请先刷新页面核对状态。"));
    } finally {
      setBusy("");
    }
  }

  return (
    <section id="links" className={"admin-panel " + styles.history}>
      <h2>{t("Links recentes", "最近生成的链接")}</h2>
      <p>{t("Compartilhe apenas com o cliente. Qualquer pessoa com o link pode abrir a lista.", "仅发给对应客户。持有链接的人都可以查看清单。")}</p>
      {notice && <strong role="status">{notice}</strong>}
      {!proposals.length && <p>{t("Nenhum link criado.", "还没有生成链接。")}</p>}
      {proposals.map(row => {
        const used = Boolean(row.orderNumber);
        const expired = row.expiresAt.getTime() <= Math.max(time, initialTime);
        const closed = used || expired || Boolean(row.revokedAt);
        const status = used ? t("Pedido criado", "已下单")
          : row.revokedAt ? t("Revogado", "已撤销")
          : expired ? t("Expirado", "已过期")
          : row.enabled ? t("Pagamento liberado", "已开放付款") : t("Só conferência", "仅核对");
        return (
          <article className={styles.historyRow} key={row.token}>
            <div className={styles.meta}>
              <div className={styles.row}>
                <strong>{money(row.subtotalCents)}</strong>
                <span className={closed ? styles.closed : row.enabled ? styles.enabled : styles.preview}>{status}</span>
                {created === row.token && <b>{t("Novo", "新生成")}</b>}
              </div>
              <span>{row.lineCount} {t("itens", "款")} · {row.pieces} {t("un.", "件")} · {formatAdminDateTime(row.createdAt, "", locale)}</span>
              {!closed && <small>{t("Válido até", "有效期至")} {formatAdminDateTime(row.expiresAt, "", locale)}</small>}
              {used && <small>{t("Pedido", "订单")} {row.orderNumber}</small>}
            </div>
            {!closed && <div className={styles.row}>
              <a className="button secondary" target="_blank" rel="noopener noreferrer" href={"/proposta#" + row.token}>
                <ExternalLink size={15} />{t("Ver lista", "查看清单")}
              </a>
              <button className="button secondary" type="button" onClick={() => copy(row.token)}>
                {copied === row.token ? <Check size={15} /> : <Copy size={15} />}
                {copied === row.token ? t("Copiado", "已复制") : t("Copiar link", "复制链接")}
              </button>
              {!row.enabled && <button className="button primary" type="button" disabled={!!busy} onClick={() => change(row.token, "enable", row.subtotalCents)}>
                {t("Liberar pagamento", "开放付款")}
              </button>}
              <button type="button" className={styles.remove} disabled={!!busy} onClick={() => change(row.token, "revoke", row.subtotalCents)}>
                {t("Revogar", "撤销链接")}
              </button>
            </div>}
            {!closed && <ProposalFreight row={row} now={Math.max(time, initialTime)} busy={!!busy} setBusy={setBusy} />}
          </article>
        );
      })}
    </section>
  );
}
