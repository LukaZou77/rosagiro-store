import { type AdminLocale, createAdminTranslator } from "@/lib/admin-i18n";
import { formatAdminDateTime } from "@/lib/date-format";
import { money } from "@/lib/money";
import type { RefundView } from "@/lib/order-refund-view";

export function OrderRefundSummary({ view, locale = "pt-BR", compact = false, admin = false }: {
  view: RefundView;
  locale?: AdminLocale;
  compact?: boolean;
  admin?: boolean;
}) {
  const t = createAdminTranslator(locale);
  const { amounts } = view;
  return (
    <section className={compact ? "order-refund compact" : "order-refund"} aria-label={view.label}>
      {(admin || compact) && <strong>{view.label}</strong>}
      {amounts && (
        <dl>
          <div><dt>{t("Valor pago", "原付款")}</dt><dd>{money(amounts.paid)}</dd></div>
          <div><dt>{t("Total reembolsado", "累计已退款")}</dt><dd>{money(amounts.refunded)}</dd></div>
          <div><dt>{t("Pago após reembolso", "退款后实付")}</dt><dd>{money(amounts.net)}</dd></div>
          {amounts.pending > 0 && <div><dt>{t("Em andamento", "退款处理中")}</dt><dd>{money(amounts.pending)}</dd></div>}
        </dl>
      )}
      {!compact && <small>{view.description}</small>}
      {admin && !compact && amounts && <small>{t("Última confirmação", "上次核实时间")} · {formatAdminDateTime(amounts.verifiedAt, "", locale)}</small>}
    </section>
  );
}
