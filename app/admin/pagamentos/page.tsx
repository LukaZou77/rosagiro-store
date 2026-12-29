import Link from "next/link";
import { AdminShell } from "@/components/AdminShell";
import { OrderRefundSummary } from "@/components/OrderRefundSummary";
import { requireAdmin } from "@/lib/auth";
import { createAdminTranslator } from "@/lib/admin-i18n";
import {
  adminPaymentFallbackMessage,
  adminPaymentMethodLabel,
  adminPaymentModeLabel,
  adminPaymentProviderLabel,
  adminPaymentRecordStatusLabel,
  adminPaymentStatusLabel,
  localizePaymentCheck
} from "@/lib/admin-i18n-content";
import { getAdminLocale } from "@/lib/admin-i18n-server";
import { formatAdminDateTime } from "@/lib/date-format";
import { money } from "@/lib/money";
import { getPaymentDiagnosticSnapshot, type PaymentDiagnosticStatus } from "@/lib/payment-diagnostics";
import { simulatedPaymentConfirmedStatus } from "@/lib/payments";

function statusClass(status: PaymentDiagnosticStatus) {
  return status.toLowerCase().replace("_", "-");
}

function shortValue(value: string | null, emptyLabel = "Não registrado") {
  if (!value) return emptyLabel;
  if (value.length <= 22) return value;
  return `${value.slice(0, 10)}...${value.slice(-6)}`;
}

export default async function AdminPaymentsPage() {
  const [admin, locale] = await Promise.all([requireAdmin("/admin/pagamentos"), getAdminLocale()]);
  const snapshot = await getPaymentDiagnosticSnapshot(locale);
  const t = createAdminTranslator(locale);
  const noticeOutcomes: Record<string, string> = {
    CARD_VALIDATION: t("Validação de cartão sem pedido", "银行卡验卡（无关联订单）"),
    EXTERNAL: t("Pagamento externo à loja", "已核实非本站付款"),
    RESOLVED: t("Processamento recuperado", "回调已恢复"),
    INCOMPLETE: t("Dados incompletos", "资料不全"),
    PROVIDER_ERROR: t("Falha na consulta ao Mercado Pago", "查询 Mercado Pago 失败"),
    REVIEW: t("Aguardando revisão", "待复核"),
    QUEUED: t("Aguardando consulta", "待只读核查"),
    UNRESOLVED: t("Dúvida na identificação", "归属存疑"),
    LOCAL: t("Pagamento desta loja", "已核实为本站付款")
  };
  const emptyValue = t("Não registrado", "未记录");
  const localizedChecks = snapshot.configChecks.map((item) => localizePaymentCheck(item, snapshot.modeLabel, locale));
  const localizedStatus = adminPaymentStatusLabel(snapshot.status, snapshot.modeLabel, locale);
  const localizedFallback = adminPaymentFallbackMessage(snapshot.status, snapshot.modeLabel, snapshot.configChecks, snapshot.fallbackMessage, locale);

  return (
    <AdminShell adminName={admin.name}>
      <div className="admin-heading">
        <p className="eyebrow">{t("Pagamentos", "支付")}</p>
        <h1>{t("Diagnóstico Mercado Pago", "Mercado Pago 诊断")}</h1>
        <p>
          {t("Confira o modo de pagamento e o registro de recebimento dos pedidos.", "查看付款模式和订单的到账记录。")}
        </p>
        <div className="admin-actions">
          <Link className="button secondary" href="/admin/pagamentos/revisao" prefetch={false}>
            {t("Revisar pagamentos", "复核付款异常")}
          </Link>
          <Link className="button secondary" href="/admin/pedidos" prefetch={false}>
            {t("Ver pedidos", "查看订单")}
          </Link>
          <Link className="button secondary" href="/admin/prontidao" prefetch={false}>
            {t("Ver prontidão", "查看系统状态")}
          </Link>
        </div>
      </div>

      <section className={`import-panel payment-diagnostic-hero ${statusClass(snapshot.status)}`}>
        <div className="readiness-group-heading">
          <div>
            <span>Checkout Pro</span>
            <h2>{localizedStatus}</h2>
          </div>
          <strong>{adminPaymentModeLabel(snapshot.modeLabel, locale)}</strong>
        </div>
        <p className="table-note">{localizedFallback}</p>
        <div className="payment-doc-links">
          <a
            className="button secondary"
            href="https://www.mercadopago.com.br/developers/en/reference/online-payments/checkout-pro/preferences/create-preference/post"
            rel="noreferrer"
            target="_blank"
          >
            Create preference API
          </a>
          <a
            className="button secondary"
            href="https://www.mercadopago.com.br/developers/en/docs/checkout-pro/payment-notifications"
            rel="noreferrer"
            target="_blank"
          >
            Payment notifications
          </a>
        </div>
      </section>

      <div className="metric-grid compact payment-metrics">
        <div>
          <span>Mercado Pago</span>
          <strong>{snapshot.counts.mercadoPagoPayments}</strong>
          <small>{t("payments registrados", "条付款记录")}</small>
        </div>
        <div>
          <span>{t("Pagamentos locais", "本地付款")}</span>
          <strong>{snapshot.counts.localPayments}</strong>
          <small>{t("Atendimento e testes", "人工核款和测试")}</small>
        </div>
        <div>
          <span>{t("Pendentes", "待付款")}</span>
          <strong>{snapshot.counts.pendingPayments}</strong>
          <small>{t("aguardando pagamento", "等待付款")}</small>
        </div>
        <div>
          <span>{t("Notificações", "付款通知")}</span>
          <strong>{snapshot.counts.webhookEvents}</strong>
          <small>{t("Desde a atualização", "启用新分类后")} · IPN {snapshot.counts.legacyReceipts} · {t("Rejeitadas", "验签拒绝")} {snapshot.counts.invalidWebhookSignatures}</small>
        </div>
        <div>
          <span>{t("Parcelamento", "分期")}</span>
          <strong>{t("até", "最多")} {snapshot.mercadoPagoMaxInstallments}x</strong>
          <small>{t("Cartão via Checkout Pro", "Checkout Pro 银行卡付款")}</small>
        </div>
      </div>

      <section className="import-panel">
        <div className="readiness-group-heading">
          <div>
            <span>{t("Configuração", "配置")}</span>
            <h2>{t("Checks do Mercado Pago", "Mercado Pago 检查")}</h2>
          </div>
          <strong>{snapshot.configChecks.filter((item) => item.status === "READY").length}/{snapshot.configChecks.length}</strong>
        </div>
        <div className="readiness-signal-list">
          {localizedChecks.map((item) => (
            <article className={`readiness-signal ${item.status.toLowerCase().replace("_", "-")}`} key={item.key}>
              <span>{item.status === "READY" ? t("Pronto", "正常") : item.status === "WARNING" ? t("Revisar", "需要复核") : t("Ação necessária", "必须处理")}</span>
              <strong>{item.label}</strong>
              <small>{item.message}</small>
            </article>
          ))}
        </div>
        <p className="table-note">
          {t("Webhook esperado: ", "预期 Webhook：")}<strong>{snapshot.webhookEndpointPath}</strong>{t(". Em live, configure esta rota com HTTPS público antes de receber pagamentos reais.", "。启用正式付款前，请使用公开 HTTPS 配置此路由。")}
        </p>
      </section>

      <section className="import-panel">
        <div className="readiness-group-heading">
          <div>
            <span>{t("Pagamentos recentes", "近期付款")}</span>
            <h2>{t("Pedidos e provider status", "订单与服务商状态")}</h2>
          </div>
          <strong>{snapshot.recentPayments.length}</strong>
        </div>
        <div className="preview-table-wrap">
          <table className="preview-table payment-diagnostic-table">
            <thead>
              <tr>
                <th>{t("Pedido", "订单")}</th>
                <th>{t("Método", "付款方式")}</th>
                <th>{t("Status", "状态")}</th>
                <th>{t("Provider", "服务商")}</th>
                <th>IDs</th>
                <th>{t("Webhook / erro", "Webhook / 错误")}</th>
              </tr>
            </thead>
            <tbody>
              {snapshot.recentPayments.map((payment) => (
                <tr key={payment.id} className={payment.syncError ? "has-error" : ""}>
                  <td>
                    <Link href={`/admin/pedidos/${payment.orderNumber}`} prefetch={false}>
                      <strong>{payment.orderNumber}</strong>
                    </Link>
                    <small>{payment.refund && payment.orderStatus === "PAID" ? payment.refund.label : payment.orderStatus}</small>
                    <small>{money(payment.amountCents)}</small>
                  </td>
                  <td>
                    <strong>{adminPaymentMethodLabel(payment.method, locale)}</strong>
                    <small>{adminPaymentProviderLabel(payment.provider, locale)}</small>
                  </td>
                  <td>
                    {payment.refund ? <OrderRefundSummary view={payment.refund} locale={locale} compact /> : (
                      <span className={payment.confirmed ? "status-chip success" : "status-chip"}>
                        {payment.providerStatus === simulatedPaymentConfirmedStatus
                          ? t("Simulação concluída", "模拟已完成")
                          : payment.status === "PAID" && !payment.confirmed
                            ? t("Recebimento a conferir", "待核对到账")
                            : adminPaymentRecordStatusLabel(payment.status, locale)}
                      </span>
                    )}
                    <small>{payment.providerStatus || t("Sem provider status", "无服务商状态")}</small>
                    {payment.providerStatusDetail ? <small>{payment.providerStatusDetail}</small> : null}
                  </td>
                  <td>{payment.provider}</td>
                  <td>
                    <small>Preference: {shortValue(payment.providerPreferenceId, emptyValue)}</small>
                    <small>Payment: {shortValue(payment.providerPaymentId, emptyValue)}</small>
                    <small>Ref: {shortValue(payment.providerExternalReference, emptyValue)}</small>
                  </td>
                  <td>
                    <small>{formatAdminDateTime(payment.lastWebhookAt, emptyValue, locale)}</small>
                    {payment.syncError ? <small>{payment.syncError}</small> : <small>{t("Sem erro de sincronização", "无同步错误")}</small>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!snapshot.recentPayments.length ? (
          <div className="empty-state">
            <strong>{t("Nenhum pagamento registrado", "暂无付款记录")}</strong>
            <p>{t("Crie um pedido de teste pelo checkout para ver o resumo aqui.", "通过结账创建测试订单后，可在此查看摘要。")}</p>
          </div>
        ) : null}
      </section>

      <section className="import-panel">
        <div className="readiness-group-heading">
          <div>
            <span>{t("Notificações recentes", "近期付款通知")}</span>
            <h2>{t("Notificações por pagamento", "付款通知明细")}</h2>
          </div>
          <strong>{snapshot.recentWebhookEvents.length}</strong>
        </div>
        {snapshot.counts.stalledWebhooks > 0 && (
          <p role="alert" className="table-note">
            {t("IDs de pagamento com notificação válida pendente há mais de 5 minutos", "已验签且超过 5 分钟仍未处理完的支付 ID 数")} · {snapshot.counts.stalledWebhooks}
          </p>
        )}
        <p className="table-note">
          {t("As notificações de pagamento com assinatura válida são agrupadas por ID. A contagem inclui reenvios e atualizações, não pedidos.",
            "验签通过的付款通知按支付 ID 合并。存档条数包含重试和状态更新，不代表订单数。")}{" "}
          {t("IPN indica apenas recebimento. Registros antigos sem validação podem incluir IPN.",
            "旧版 IPN 仅表示收到通知。历史未验证记录中也可能包含 IPN。")}
        </p>
        <div className="preview-table-wrap">
          <table className="preview-table payment-diagnostic-table">
            <thead>
              <tr>
                <th>{t("Último evento", "最新事件")}</th>
                <th>Data ID</th>
                <th>{t("Tipo / ação", "类型 / 动作")}</th>
                <th>{t("Assinatura", "签名")}</th>
                <th>{t("Processamento", "处理状态")}</th>
              </tr>
            </thead>
            <tbody>
              {snapshot.recentWebhookEvents.map((event) => (
                <tr key={event.id} className={event.kind === "rejected" ? "has-error" : ""}>
                  <td>
                    <strong>{shortValue(event.providerEventId, emptyValue)}</strong>
                    <small>Request: {shortValue(event.requestId, emptyValue)}</small>
                  </td>
                  <td>
                    <strong>{shortValue(event.dataId, emptyValue)}</strong>
                    <small>{t("Eventos arquivados", "存档事件")} · {event.eventCount}</small>
                  </td>
                  <td>
                    <strong>{event.eventType || t("Sem tipo", "无类型")}</strong>
                    <small>{event.action || t("Sem ação", "无动作")}</small>
                  </td>
                  <td>
                    <span className={event.signatureValid ? "status-chip success" : event.kind === "rejected" ? "status-chip warning" : "status-chip"}>
                      {event.kind === "legacy" ? t("IPN sem validação", "旧版 IPN 未验签")
                        : event.kind === "historical" ? t("Histórico sem validação", "历史未验证")
                        : event.signatureValid ? t("Válida", "有效") : t("Rejeitada", "验签拒绝")}
                    </span>
                  </td>
                  <td>
                    <small>{t("Criado: ", "创建时间：")}{formatAdminDateTime(event.createdAt, emptyValue, locale)}</small>
                    {event.outcome && <small>{noticeOutcomes[event.outcome]}</small>}
                    {event.kind !== "external" && event.kind !== "resolved" && event.kind !== "card_validation" && (
                      <small>{event.kind === "legacy" ? t("Apenas recebido", "仅收件")
                        : event.kind === "pending" ? t("Processamento pendente", "待处理")
                        : event.kind === "rejected" ? t("Não processado", "未处理")
                        : event.kind === "historical" ? t("Consulte o pedido", "以订单为准")
                        : t("Processado em ", "处理于 ") + formatAdminDateTime(event.processedAt, emptyValue, locale)}</small>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!snapshot.recentWebhookEvents.length ? (
          <div className="empty-state">
            <strong>{t("Nenhum webhook recebido", "尚未收到 Webhook")}</strong>
            <p>{t("Isso é esperado enquanto a loja estiver local ou sem URL HTTPS pública.", "当店铺仍在本地运行或没有公开 HTTPS URL 时，这是正常情况。")}</p>
          </div>
        ) : null}
      </section>
    </AdminShell>
  );
}
