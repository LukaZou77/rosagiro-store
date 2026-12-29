import Link from "next/link";
import { notFound } from "next/navigation";
import { confirmManualOrderPaymentAction, updateOrderStatusAction } from "@/app/admin/order-actions";
import { AdminProductSubmitButton } from "@/components/AdminProductSubmitButton";
import { AdminShell } from "@/components/AdminShell";
import { requireAdmin } from "@/lib/auth";
import { orderListReturnPath } from "@/lib/admin-order-navigation";
import { createAdminTranslator } from "@/lib/admin-i18n";
import { getAdminLocale } from "@/lib/admin-i18n-server";
import { formatAdminDateTime } from "@/lib/date-format";
import { prisma } from "@/lib/db";
import { allowedJtStatusChange, hasSettledJtFreight, jtSettlementSelect } from "@/lib/jt-dispatch";
import { jtDispatchAccess } from "@/lib/jt-dispatch-access";
import { jtPaymentMethodLabels } from "@/lib/jt-paid-method";
import { isSeparateFreight, separateFreightNotice } from "@/lib/freight-policy";
import { mercadoPagoPaymentAwaiting, savedMercadoPagoCheckoutUrl } from "@/lib/mercado-pago-checkout-url";
import { money } from "@/lib/money";
import { orderRefundSelect, orderRefundView } from "@/lib/order-refund-view";
import { OrderRefundSummary } from "@/components/OrderRefundSummary";
import { createAdminOrderSharePath } from "@/lib/order-access";
import { orderStatusChoices } from "@/lib/order-fulfillment";
import { orderPickupDisplay } from "@/lib/order-pickup-display";
import { canEditFulfillmentProgress } from "@/lib/order-fulfillment-progress";
import { canConfirmManualPayment, isPaymentConfirmed, paymentMethodLabel, paymentModeForEnvironment, paymentProviderLabel, paymentStatusLabel } from "@/lib/payments";
import { OrderFulfillmentProgress } from "./OrderFulfillmentProgress";
import { JtDispatchPanel } from "./JtDispatchPanel";

const statusLabels: Record<string, string> = {
  PENDING_PAYMENT: "Aguardando pagamento",
  PAID: "Pago",
  FULFILLING: "Em separação",
  SHIPPED: "Enviado",
  CANCELED: "Cancelado"
};

const statusLabelsZh: Record<string, string> = {
  PENDING_PAYMENT: "等待付款",
  PAID: "已付款",
  FULFILLING: "配货中",
  SHIPPED: "已发货",
  CANCELED: "已取消"
};

const addressMatchLabels: Record<string, string> = {
  VALIDATED: "Validado",
  NEEDS_REVIEW: "Conferir manualmente",
  FAILED: "Falhou",
  DISABLED: "Não configurado",
  NOT_CHECKED: "Não checado"
};

const addressMatchLabelsZh: Record<string, string> = {
  VALIDATED: "已验证",
  NEEDS_REVIEW: "需人工核对",
  FAILED: "验证失败",
  DISABLED: "未配置",
  NOT_CHECKED: "未检查"
};

type PageProps = {
  params: Promise<{ orderNumber: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

function single(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function absoluteShareUrl(path: string) {
  const configuredUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!configuredUrl) return path;
  try {
    return new URL(path, configuredUrl).toString();
  } catch {
    return path;
  }
}

export default async function AdminOrderDetailPage({ params, searchParams }: PageProps) {
  const [admin, locale] = await Promise.all([requireAdmin(), getAdminLocale()]);
  const t = createAdminTranslator(locale);
  const localizedStatusLabels = locale === "zh-CN" ? statusLabelsZh : statusLabels;
  const localizedAddressLabels = locale === "zh-CN" ? addressMatchLabelsZh : addressMatchLabels;
  const { orderNumber } = await params;
  const query = searchParams ? await searchParams : {};
  const returnTo = orderListReturnPath(single(query.returnTo));
  const saved = single(query.saved);
  const error = single(query.error);
  const order = await prisma.order.findUnique({
    where: { orderNumber },
    include: { items: true, payment: { include: { refund: orderRefundSelect } }, paymentReviewIssues: jtSettlementSelect.paymentReviewIssues }
  });
  if (!order) notFound();
  const jt = order.shippingQuoteStatus === "JT_QUOTED";
  const methods = jtPaymentMethodLabels(order, locale);
  const refund = orderRefundView(order, locale);
  const { enabled: jtEnabled, simulation } = jtDispatchAccess();
  const paymentConfirmed = jt ? hasSettledJtFreight(order, simulation) : isPaymentConfirmed(order.payment?.status, order.payment?.paidAt, order.payment?.providerStatus);
  const manualPayment = canConfirmManualPayment(order.payment) && !paymentConfirmed && order.status !== "CANCELED" &&
    (!jt || order.payment?.status !== "PAID");
  const paymentNeedsReview = !paymentConfirmed && (
    order.payment?.status === "PAID" || (order.status !== "PENDING_PAYMENT" && order.status !== "CANCELED")
  );
  const awaitingMercadoPago = !refund && mercadoPagoPaymentAwaiting(order);
  const canResumeMercadoPago = Boolean(savedMercadoPagoCheckoutUrl(order, paymentModeForEnvironment()));
  const separateFreight = isSeparateFreight(order);
  const pickup = orderPickupDisplay(order.shippingQuoteStatus, locale);
  const showShipment = !jt && !pickup;
  let customerShareUrl: string | null = null;
  try {
    customerShareUrl = absoluteShareUrl(createAdminOrderSharePath(order.orderNumber));
  } catch {
    customerShareUrl = null;
  }

  return (
    <AdminShell adminName={admin.name}>
      <div className="admin-heading">
        <p className="eyebrow">{t("Pedido", "订单")}</p>
        <h1>{order.orderNumber}</h1>
        <Link href={returnTo} prefetch={false}>{t("Voltar aos pedidos", "返回订单列表")}</Link>
      </div>
      {saved ? (
        <div className="admin-notice success" role="status">
          {t("Pedido atualizado com sucesso.", "订单更新成功。")}
        </div>
      ) : null}
      {error ? (
        <div className="admin-notice error" role="alert">
          {error}
        </div>
      ) : null}
      {jt && jtEnabled ? <JtDispatchPanel order={order} returnTo={returnTo} locale={locale} settled={paymentConfirmed} simulation={simulation} /> : null}
      <OrderFulfillmentProgress
        key={`${order.orderNumber}:${order.fulfillmentProgressVersion}`}
        orderNumber={order.orderNumber}
        returnTo={returnTo}
        version={order.fulfillmentProgressVersion}
        stockStatus={order.stockCheckStatus}
        freightProgress={separateFreight ? order.separateFreightProgress : null}
        quotedCents={separateFreight ? order.separateFreightQuotedCents : null}
        readOnly={!canEditFulfillmentProgress(order.status)}
      />
      <section className="admin-detail-grid">
        <div className="cart-panel">
          <h2>{t("Cliente", "客户")}</h2>
          <p>{order.customerName}</p>
          <p>{order.customerEmail}</p>
          <p>{order.customerPhone} / CPF ou CNPJ {order.customerCpf}</p>
          {pickup && <strong>{t("Endereço de cadastro e faturamento", "客户登记及账单地址")}</strong>}
          <p>
            {order.street}, {order.number} {order.complement ? `- ${order.complement}` : ""}
          </p>
          <p>
            {order.district}, {order.city} - {order.state}, CEP {order.cep}
          </p>
          <div className={`address-match-card admin ${order.addressMatchStatus.toLowerCase().replace("_", "-")}`}>
            <span>{localizedAddressLabels[order.addressMatchStatus] || order.addressMatchStatus}</span>
            <strong>{order.addressMatchFormatted || t("Endereço salvo sem padronização externa", "地址已保存，但未经外部标准化")}</strong>
            <small>{pickup ? t("Confira os dados do cadastro.", "请核对客户登记资料。") : order.addressMatchMessage || t("Confira antes do envio.", "发货前请核对。")}</small>
            {order.addressLatitude !== null && order.addressLongitude !== null ? (
              <small>
                {t("Coordenadas: ", "坐标：")}{order.addressLatitude.toFixed(6)}, {order.addressLongitude.toFixed(6)}
              </small>
            ) : null}
            {order.addressMatchPlaceId ? <small>Place ID: {order.addressMatchPlaceId}</small> : null}
            {order.addressMatchGranularity ? <small>{t("Granularidade: ", "地址精度：")}{order.addressMatchGranularity}</small> : null}
          </div>
        </div>
        <div className="summary-panel">
          <h2>{t("Status", "状态")}</h2>
          {customerShareUrl ? (
            <div className="address-match-card admin needs-review">
              <span>{t("Link seguro do cliente", "客户安全链接")}</span>
              <strong>{t("Válido por 15 minutos e restrito a este pedido.", "15 分钟内有效，仅限此订单。")}</strong>
              <input aria-label={t("Link seguro do cliente", "客户安全链接")} readOnly type="text" value={customerShareUrl} />
              <Link className="button secondary" href={customerShareUrl} prefetch={false} rel="noreferrer" target="_blank">
                {t("Abrir link seguro", "打开安全链接")}
              </Link>
            </div>
          ) : (
            <div className="admin-notice error" role="alert">
              {t("Link seguro indisponível: confira SESSION_SECRET.", "安全链接不可用：请检查 SESSION_SECRET。")}
            </div>
          )}
          <form action={updateOrderStatusAction} className="status-form detail-status-form">
            <input type="hidden" name="orderNumber" value={order.orderNumber} />
            <input type="hidden" name="detail" value="1" />
            <input type="hidden" name="expectedStatus" value={order.status} />
            <input type="hidden" name="returnTo" value={returnTo} />
            <select aria-label={t("Status do pedido", "订单状态")} name="status" defaultValue={order.status}>
              {orderStatusChoices(order.status, paymentConfirmed).filter(value =>
                !jt || allowedJtStatusChange(order.status, value)).map((value) => (
                <option value={value} key={value}>
                  {refund && value === "PAID" && order.status === value ? t("Pagamento original confirmado", "原付款已确认") :
                    pickup && value === "SHIPPED" ? t("Retirado", "已取货") : localizedStatusLabels[value]}
                </option>
              ))}
            </select>
            {showShipment && <>
              <label>{t("Transportadora do envio", "发货快递公司")}<input name="fulfillmentCarrier" maxLength={100} defaultValue={order.fulfillmentCarrier || ""} /></label>
              <label>{t("Código de rastreio", "物流单号")}<input name="trackingCode" maxLength={120} defaultValue={order.trackingCode || ""} /></label>
            </>}
            <AdminProductSubmitButton label={showShipment ? t("Salvar status e envio", "保存状态和物流") : t("Salvar status", "保存状态")} />
          </form>
          <div className="summary-block">
            <div>
              <span>{t("Pagamento", "付款")}</span>
              {methods ? (
                <span>
                  Mercado Pago<br />
                  <strong>{methods.actual}</strong>
                  {methods.initial && <><br /><small>{methods.initial}</small></>}
                </span>
              ) : (
                <strong>{paymentProviderLabel(order.payment?.provider)} / {paymentMethodLabel(order.payment?.method)}</strong>
              )}
              {!refund && <small>{paymentNeedsReview ? t("Recebimento a conferir", "待核对到账") : paymentStatusLabel(order.payment?.status)}</small>}
            </div>
            <div>
              <span>{t("Subtotal", "商品小计")}</span>
              <strong>{money(order.subtotalCents)}</strong>
            </div>
            {order.discountCents > 0 ? (
              <div>
                <span>{t("Desconto", "折扣")}</span>
                <strong>-{money(order.discountCents)}</strong>
              </div>
            ) : null}
            {!pickup && <div>
              <span>{t("Frete", "运费")}</span>
              <strong>{separateFreight ? t("A combinar e pagar separadamente", "另行核算并收取") : money(order.shippingCents)}</strong>
            </div>}
            <div>
              <span>{t("Método", "配送方式")}</span>
              <strong>{pickup?.label || order.shippingServiceLabel || order.shippingMethod}</strong>
            </div>
            <div className="summary-total">
              <span>{separateFreight || pickup ? t("Valor dos produtos", "商品金额") : t("Total", "总额")}</span>
              <strong>{money(order.totalCents)}</strong>
            </div>
          </div>
          {refund && <OrderRefundSummary view={refund} locale={locale} admin />}
          {pickup ? (
            <div className="address-match-card admin">
              <strong>{t("A loja cobra somente os produtos.", "店铺只收取商品款。")}</strong>
              {order.status !== "SHIPPED" && order.status !== "CANCELED" &&
                <small>{t(pickup.adminInstruction, pickup.adminInstructionZh)}</small>}
            </div>
          ) : (
          <div className={`address-match-card admin ${order.shippingQuoteStatus.toLowerCase().replace("_", "-")}`}>
            <span>{order.shippingQuoteStatus}</span>
            <strong>
              {separateFreight
                ? t("Cobrança fora do site", "网站外另行收取")
                : `${order.shippingCarrier || t("Frete", "运费")} ${order.shippingZone ? `/ ${order.shippingZone}` : ""}`}
            </strong>
            <small>{separateFreight ? separateFreightNotice : order.shippingQuoteMessage || t("Frete salvo para conferência.", "运费已保存，等待核对。")}</small>
            {order.shippingWeightGrams ? (
              <small>
                {t("Peso cobrado: ", "计费重量：")}{(order.shippingWeightGrams / 1000).toLocaleString(locale, { maximumFractionDigits: 3 })} kg
              </small>
            ) : null}
            {order.shippingRateId ? <small>Rate ID: {order.shippingRateId}</small> : null}
          </div>
          )}
          {order.payment?.provider === "MERCADO_PAGO" ? (
            <div className={`address-match-card admin ${order.payment.syncError ? "failed" : "needs-review"}`}>
              <span>Mercado Pago</span>
              <strong>{order.payment.providerStatus || t("Aguardando status", "等待状态更新")}</strong>
              {order.payment.providerStatusDetail ? <small>{t("Detalhe: ", "详情：")}{order.payment.providerStatusDetail}</small> : null}
              {order.payment.providerPreferenceId ? <small>Preference ID: {order.payment.providerPreferenceId}</small> : null}
              {order.payment.providerPaymentId ? <small>Payment ID: {order.payment.providerPaymentId}</small> : null}
              {order.payment.lastWebhookAt ? <small>Webhook: {formatAdminDateTime(order.payment.lastWebhookAt, t("Sem registro", "未记录"), locale)}</small> : null}
              {order.payment.syncError ? <small>{order.payment.syncError}</small> : null}
              {awaitingMercadoPago ? (
                <small>{canResumeMercadoPago
                  ? t("O cliente pode continuar o pagamento pelo link seguro do pedido.", "客户可以通过订单安全链接继续付款。")
                  : t("Confira o pedido no Mercado Pago antes de orientar uma nova cobrança.", "请先在 Mercado Pago 核对这笔订单，再指导客户付款。")}</small>
              ) : null}
            </div>
          ) : null}
          {manualPayment ? (
            <form action={confirmManualOrderPaymentAction} className="address-match-card admin needs-review manual-pix-admin-card">
              <input type="hidden" name="orderNumber" value={order.orderNumber} />
              <input type="hidden" name="returnTo" value={returnTo} />
              <span>{order.payment?.method === "PIX" ? t("Pix manual", "人工 Pix") : t("Transferência bancária", "银行转账")}</span>
              <strong>{t("Confirme somente após conferir o recebimento no extrato bancário.", "请在银行流水中核实到账后确认。")}</strong>
              <button className="button primary" type="submit">
                {t("Confirmar recebimento", "确认到账")}
              </button>
            </form>
          ) : null}
        </div>
      </section>
      <section className="cart-panel admin-order-items">
        <h2>{t("Itens", "订单商品")}</h2>
        {order.items.map((item) => (
          <article className="cart-row" key={item.id}>
            <img src={item.productImage} alt={item.productName} />
            <div>
              <span>{item.productBrand}</span>
              <strong>{item.productName}</strong>
              {item.productSkuName ? <small>{item.productSkuName} #{item.productSkuCode}</small> : null}
              {item.packagePieces && item.packageCount && item.packagePriceCents ? (
                <small>
                  {item.packageCount} {item.packageCount === 1 ? t("embalagem", "包") : t("embalagens", "包")}
                  {" · "}{item.packagePieces} {t("un. por embalagem", "件／包")}
                  {" · "}{money(item.packagePriceCents)} {t("por embalagem", "／包")}
                </small>
              ) : (
                <small>{item.quantity} {t("un.", "件")} · {t("Preço unitário registrado", "记录单价")} {money(item.unitPriceCents)}</small>
              )}
            </div>
            <strong>{money(item.lineTotalCents)}</strong>
          </article>
        ))}
      </section>
    </AdminShell>
  );
}
