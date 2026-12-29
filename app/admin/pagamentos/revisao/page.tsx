import Link from "next/link";
import { AdminShell } from "@/components/AdminShell";
import { createAdminTranslator } from "@/lib/admin-i18n";
import { getAdminLocale } from "@/lib/admin-i18n-server";
import { requireAdmin } from "@/lib/auth";
import { formatAdminDateTime } from "@/lib/date-format";
import { money } from "@/lib/money";
import { listOrderRefunds } from "@/lib/order-refund-list";
import { OrderRefundSummary } from "@/components/OrderRefundSummary";
import {
  getPaymentReviewQueue,
  paymentReviewKinds,
  paymentReviewPendingHours,
  type PaymentReviewFilter,
  type PaymentReviewKind
} from "@/lib/payment-review-queue";

type PageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const reviewPath = "/admin/pagamentos/revisao";

function reviewHref(kind: PaymentReviewFilter | undefined, page: number) {
  const params = new URLSearchParams();
  if (kind) params.set("kind", kind);
  if (page > 1) params.set("page", String(page));
  return params.size > 0 ? `${reviewPath}?${params}` : reviewPath;
}

export default async function AdminPaymentReviewPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const kind = paymentReviewKinds.find((item) => item === params.kind);
  const rawPage = typeof params.page === "string" ? Number(params.page) : 1;
  const requestedPage = Number.isSafeInteger(rawPage) && rawPage > 0 ? rawPage : 1;
  const [admin, locale] = await Promise.all([requireAdmin(reviewHref(kind, requestedPage)), getAdminLocale()]);
  const { rows, page, pageCount, total } = await getPaymentReviewQueue({ kind, page: requestedPage });
  const refunds = await listOrderRefunds(rows.filter(row => row.kind === "PAYMENT_DISPUTE").map(row => row.orderId), locale);
  const t = createAdminTranslator(locale);
  const missing = t("Sem registro", "未记录");
  const pendingHours = paymentReviewPendingHours;
  const reasons: Record<PaymentReviewKind, { label: string; detail: string }> = {
    AMOUNT_MISMATCH: {
      label: t("Valor divergente", "金额不符"),
      detail: t("O valor informado pelo Mercado Pago difere do total do pedido.", "Mercado Pago 报告的金额与订单总额不符。")
    },
    CANCELED_APPROVAL: {
      label: t("Aprovação em pedido cancelado", "已取消订单有关联付款获批"),
      detail: t("Há registro de pagamento aprovado associado a um pedido cancelado.", "这笔已取消订单有关联的付款获批记录。")
    },
    MULTIPLE_APPROVALS: {
      label: t("Mais de um pagamento aprovado", "同一订单有多笔付款获批"),
      detail: t("O Mercado Pago informou outro pagamento aprovado para o mesmo pedido.", "Mercado Pago 报告该订单还有另一笔付款获批。")
    },
    PAYMENT_DISPUTE: {
      label: t("Estorno ou contestação", "退款、拒付或争议"),
      detail: t("Há indicação de reembolso, contestação ou mediação no Mercado Pago.", "Mercado Pago 显示退款、拒付或正在处理的付款争议。")
    },
    SETTLEMENT_BLOCKED: {
      label: t("Confirmação bloqueada", "付款确认受阻"),
      detail: t("O Mercado Pago informou a aprovação. Confira a confirmação do pagamento no pedido.", "Mercado Pago 报告付款获批，请核对订单中的付款确认记录。")
    },
    LONG_PENDING: {
      label: t(`Aguardando há ${pendingHours} h ou mais`, `等待已满 ${pendingHours} 小时`),
      detail: t("A confirmação do pagamento segue pendente.", "付款仍待确认。")
    }
  };
  const orderStatusLabels = new Map([
    ["PENDING_PAYMENT", t("Aguardando pagamento", "等待付款")],
    ["PAID", t("Pago", "已付款")],
    ["FULFILLING", t("Em separação", "配货中")],
    ["SHIPPED", t("Enviado", "已发货")],
    ["CANCELED", t("Cancelado", "已取消")]
  ]);
  const providerStatusLabels = new Map([
    ["preference_created", t("Checkout criado", "已创建支付链接")],
    ["preference_reconciled", t("Checkout identificado", "已找到支付链接")],
    ["approved", t("Aprovado", "获批")],
    ["authorized", t("Autorizado", "已授权")],
    ["pending", t("Pendente", "待处理")],
    ["in_process", t("Em processamento", "处理中")],
    ["in_mediation", t("Em mediação", "争议处理中")],
    ["rejected", t("Recusado", "已拒绝")],
    ["cancelled", t("Cancelado", "已取消")],
    ["refunded", t("Reembolsado", "已退款")],
    ["charged_back", t("Chargeback", "已拒付")]
  ]);
  const evidenceLabels = {
    recorded: t("Primeiro registro", "首次记录"),
    legacy: t("Atualização do registro anterior", "历史付款记录更新时间"),
    aging: t("Criação do pedido", "订单创建时间")
  };

  return (
    <AdminShell adminName={admin.name}>
      <div className="admin-heading">
        <p className="eyebrow">{t("Pagamentos", "支付")}</p>
        <h1>{t("Revisão de pagamentos", "付款异常复核")}</h1>
        <p>{t("Confira divergências e pagamentos que seguem pendentes. Abra o pedido para consultar os detalhes.", "核对付款异常与超时待确认的记录。点击订单号查看详情。")}</p>
        <div className="admin-actions">
          <Link className="button secondary" href="/admin/pagamentos" prefetch={false}>
            {t("Diagnóstico Mercado Pago", "Mercado Pago 诊断")}
          </Link>
        </div>
      </div>

      <form className="filters admin-filters" action={reviewPath} method="get">
        <label>
          <span>{t("Motivo da revisão", "复核原因")}</span>
          <select name="kind" defaultValue={kind ?? ""}>
            <option value="">{t("Todos", "全部")}</option>
            {paymentReviewKinds.map((item) => <option key={item} value={item}>{reasons[item].label}</option>)}
          </select>
        </label>
        <button className="button primary" type="submit">{t("Aplicar", "应用筛选")}</button>
      </form>

      <section className="import-panel" aria-labelledby="payment-review-results">
        <div className="readiness-group-heading">
          <h2 id="payment-review-results">{t("Registros para conferência", "待复核记录")}</h2>
          <strong>{total.toLocaleString(locale)}</strong>
        </div>
        {rows.length > 0 ? (
          <div className="preview-table-wrap" role="region" tabIndex={0} aria-labelledby="payment-review-results">
            <table className="preview-table payment-diagnostic-table">
              <thead>
                <tr>
                  <th scope="col">{t("Pedido", "订单")}</th>
                  <th scope="col">{t("Motivo", "原因")}</th>
                  <th scope="col">Mercado Pago</th>
                  <th scope="col">{t("Valores", "金额")}</th>
                  <th scope="col">{t("Data e origem", "时间与来源")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const current = refunds.get(row.orderId);
                  const refund = row.kind === "PAYMENT_DISPUTE" && row.providerPaymentId === current?.paymentId ? current?.view : null;
                  return (
                  <tr key={row.key}>
                    <td>
                      {/^RG-[A-Z0-9-]{1,60}$/.test(row.orderNumber) ? (
                        <Link href={`/admin/pedidos/${encodeURIComponent(row.orderNumber)}`} prefetch={false}>
                          <strong>{row.orderNumber}</strong>
                        </Link>
                      ) : <strong>{row.orderNumber}</strong>}
                      <small>{refund && row.orderStatus === "PAID" ? refund.label :
                        orderStatusLabels.get(row.orderStatus) ?? t("Status desconhecido", "未知状态")}</small>
                    </td>
                    <td>
                      <span className={row.evidence === "aging" ? "status-chip" : "status-chip warning"}>{reasons[row.kind].label}</span>
                      {refund ? <OrderRefundSummary view={refund} locale={locale} compact /> : <small>{reasons[row.kind].detail}</small>}
                    </td>
                    <td>
                      <strong>{row.providerStatus ? (providerStatusLabels.get(row.providerStatus) ?? t("Status desconhecido", "未知状态")) : missing}</strong>
                      {row.providerPaymentId && /^[1-9]\d{0,29}$/.test(row.providerPaymentId) ? (
                        <small>{t(`Pagamento ${row.providerPaymentId}`, `付款编号 ${row.providerPaymentId}`)}</small>
                      ) : null}
                    </td>
                    <td>
                      <small>{t("Esperado", "应付金额")}</small>
                      <strong>{row.expectedCents === null ? missing : money(row.expectedCents)}</strong>
                      <small>{t("Informado pelo Mercado Pago", "Mercado Pago 报告金额")}</small>
                      <strong>{row.observedCents === null ? missing : money(row.observedCents)}</strong>
                    </td>
                    <td>
                      <strong>{formatAdminDateTime(row.observedAt, missing, locale)}</strong>
                      <small>{evidenceLabels[row.evidence]}</small>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state">
            <strong>{kind ? t("Nenhum registro para este motivo", "暂无符合该原因的记录") : t("Nenhum registro para conferir", "暂无待复核记录")}</strong>
            {kind ? <Link href={reviewPath} prefetch={false}>{t("Ver todos os motivos", "查看全部原因")}</Link> : null}
          </div>
        )}
      </section>

      {pageCount > 1 ? (
        <nav className="admin-pagination" aria-label={t("Paginação da revisão de pagamentos", "付款异常复核分页")}>
          {page > 1 ? <Link href={reviewHref(kind, page - 1)} prefetch={false}>{t("Anterior", "上一页")}</Link> : <span>{t("Anterior", "上一页")}</span>}
          <span>{t(`Página ${page} de ${pageCount}`, `第 ${page} 页，共 ${pageCount} 页`)}</span>
          {page < pageCount ? <Link href={reviewHref(kind, page + 1)} prefetch={false}>{t("Próxima", "下一页")}</Link> : <span>{t("Próxima", "下一页")}</span>}
        </nav>
      ) : null}
    </AdminShell>
  );
}
