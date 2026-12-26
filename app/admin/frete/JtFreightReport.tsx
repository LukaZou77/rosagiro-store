import Link from "next/link";
import { createAdminTranslator, type AdminLocale } from "@/lib/admin-i18n";
import { prisma } from "@/lib/db";
import { freightDifference } from "@/lib/freight-profit";
import { jtLedgerPath, readJtLedger } from "@/lib/jt-dispatch-ledger";
import { money } from "@/lib/money";
import styles from "./jt.module.css";

type Props = {
  locale: AdminLocale;
  simulation: boolean;
  query: Record<string, string | string[] | undefined>;
};

export async function JtFreightReport({ locale, simulation, query }: Props) {
  const t = createAdminTranslator(locale);
  const { rows, total, unshipped, filter, period, page, pages, summary, selection, reviewCosts } = await readJtLedger(prisma, simulation, query);
  const { collected, matchedCollected, pending, paid, gross, mean, losses, reconciled, lossAmount } = selection;
  const periods = [
    ["all", t("Todo o período", "全部时间")],
    ["today", t("Hoje", "今天")],
    ["month", t("Este mês", "本月")],
    ["last-month", t("Mês passado", "上月")]
  ] as const;
  const periodLabel = periods.find(([key]) => key === period)![1];
  const filters = [
    ["all", t("Todos", "全部"), total],
    ["unshipped", t("A enviar", "待发货"), unshipped],
    ["shipped", t("Enviados", "已发货"), total - unshipped],
    ["pending", t("Sem custo informado", "成本待填"), summary.pending],
    ["reconciled", t("Com custo informado", "已录成本"), summary.reconciled],
    ["loss", t("Com prejuízo", "亏损"), summary.losses]
  ] as const;
  const active = filters.find(([key]) => key === filter)![1];
  const orders = (count: number) => t(`${count} ${count === 1 ? "pedido" : "pedidos"}`, `${count} 单`);
  const metrics = [
    ["collected", t("Frete recebido", "已收运费"), collected, orders(selection.total)],
    ["paid", t("Pago à J&T", "已录实付 J&T"), paid, `${t("Com custo", "已录成本")} · ${orders(reconciled)}`],
    ["gross", t("Diferença bruta", "运费毛差额"), gross, `${t("Recebido com custo informado", "同批订单已收")} · ${reconciled ? money(matchedCollected) : "—"}`],
    ["mean", t("Média por pedido", "平均每单毛差额"), mean, t("Só pedidos com custo informado", "仅统计已录成本订单")],
    ["loss", t("Prejuízo acumulado", "亏损订单合计"), lossAmount, `${t("Com prejuízo", "亏损")} · ${orders(losses)}`],
    ["pending", t("Recebido sem custo informado", "成本待填订单已收"), collected - matchedCollected, `${t("Fora da diferença", "未计入毛差")} · ${orders(pending)}`]
  ] as const;

  return <>
    <header className="admin-page-heading">
      <div className={styles.reportTitle}>
        <span className="admin-eyebrow">{simulation ? t("Simulação local · Sem cobranças reais", "本机模拟 · 无实际收款") : t("Operação", "运营")}</span>
        <h1>{t("Fretes J&T", "J&T 运费统计")}</h1>
        <p>{simulation ? t("Use apenas pedidos de teste. Não faça envios reais.", "仅限测试订单，请勿实际寄件。") :
          t("O cliente já pagou o frete. Após criar o envio na J&T, registre o rastreio e o custo no pedido.", "运费已随订单收取。在 J&T 建单后，请回到订单录入运单号和实付成本。")}</p>
      </div>
      <Link className="button secondary" href="/admin/pedidos" prefetch={false}>{t("Ver pedidos", "查看订单")}</Link>
    </header>
    <div className={styles.period}>
      <span id="jt-paid-period">{t("Data do pagamento · Horário de São Paulo", "客户付款日期 · 圣保罗时间")}</span>
      <div role="group" aria-labelledby="jt-paid-period">
        {periods.map(([key, label]) => <Link key={key} href={jtLedgerPath(filter, key)} prefetch={false}
          aria-current={period === key ? "true" : undefined}>{label}</Link>)}
      </div>
    </div>
    {reviewCosts.count > 0 && <aside className={styles.review} role="status">
      <strong>{t("Pagamento divergente após o envio", "已发货订单付款金额不符")}</strong>
      <p>{t(
        `O custo da J&T para ${orders(reviewCosts.count)} com pagamento divergente foi de ${money(reviewCosts.paid)}. Esses pedidos ficam fora dos totais e da diferença bruta.`,
        `所选期间共 ${orders(reviewCosts.count)}，实付 J&T ${money(reviewCosts.paid)}。这笔支出单独列示，相关订单暂不计入下方合计和毛差额。`
      )}</p>
      <div><span>{reviewCosts.count > 5 ? t("Últimos 5 pedidos", "最近 5 单") : t("Conferir pedidos", "核对订单")}</span>
        {reviewCosts.orders.map(number => <Link key={number} prefetch={false}
          href={`/admin/pedidos/${encodeURIComponent(number)}`}>{number}</Link>)}
      </div>
    </aside>}
    <div className={`${styles.heading} ${styles.tabs}`}>
      <nav aria-label={t("Filtrar pedidos", "筛选订单")}>
        {filters.map(([key, label, count]) => <Link key={key} href={jtLedgerPath(key, period)} prefetch={false} aria-current={filter === key ? "page" : undefined}>{label} · {count}</Link>)}
      </nav>
    </div>
    <div className={styles.scope}>
      <h2>{active} · {orders(selection.total)}</h2>
      <span>{periodLabel} · {t("Todas as páginas da seleção", "当前筛选的所有分页")}</span>
    </div>
    <dl className={styles.metrics} data-jt-summary={filter}>
      {metrics.map(([key, label, value, hint]) => <div key={key} data-metric={key}>
        <dt>{label}</dt><dd className={(value ?? 0) < 0 || (key === "loss" && value) ? styles.loss : undefined}>{value == null ? "—" : money(value)}</dd>
        <dd className={styles.hint}>{hint}</dd>
      </div>)}
    </dl>
    <p className={styles.note}>{t("A diferença bruta desconta o custo da J&T do frete recebido nos mesmos pedidos, inclusive antes do envio. Já inclui os prejuízos. Não desconta taxas nem impostos.", "毛差额按已录成本订单的已收运费减去同批实付 J&T 运费计算，含待发货订单。亏损已计入毛差额，未扣手续费和税费。")}</p>
    <section className={`admin-panel ${styles.report}`}>
      <div className={styles.heading}>
        <h2>{t("Conferência por pedido", "逐单核对")}</h2>
        {selection.total > 0 ? <span className={styles.range}>{selection.first}–{selection.last} / {orders(selection.total)}</span> : null}
      </div>
      {rows.map(order => {
        const difference = freightDifference(order);
        const cost = order.jtDispatch?.actualCostCents;
        return <article className={styles.row} key={order.orderNumber}>
          <div>
            <Link href={`/admin/pedidos/${encodeURIComponent(order.orderNumber)}#jt-envio`} prefetch={false}>{order.orderNumber}</Link>
            <small>{order.city} · {order.state}</small>
            <small>{order.shipped ? t("Enviado", "已发货") : t("A enviar", "待发货")}</small>
          </div>
          <div><small>{t("Rastreio", "运单号")}</small>{order.jtDispatch?.trackingCode ?? t("Sem código", "未录入")}</div>
          <div><small>{t("Recebido", "已收")}</small>{money(order.shippingCents)}</div>
          <div><small>{t("Pago à J&T", "实付 J&T")}</small>{cost == null ? t("A conferir", "待核对") : money(cost)}</div>
          <div><small>{t("Diferença", "毛差额")}</small><strong className={(difference ?? 0) < 0 ? styles.loss : undefined}>{difference == null ? "—" : money(difference)}</strong></div>
          <Link className="button secondary" href={`/admin/pedidos/${encodeURIComponent(order.orderNumber)}#jt-envio`} prefetch={false}>
            {!order.jtDispatch ? t("Registrar envio", "录入发货") : cost == null ? t("Informar custo", "补录成本") : t("Ver envio", "查看发货")}
          </Link>
        </article>;
      })}
      {!rows.length ? <div className="admin-empty-compact">{t("Nenhum pedido nesta seleção.", "此筛选下暂无订单。")}</div> : null}
      {pages > 1 ? <nav className="admin-pagination" aria-label={t("Paginação", "分页")}>
        {page > 1 ? <Link prefetch={false} href={jtLedgerPath(filter, period, page - 1)}>{t("Anterior", "上一页")}</Link> : null}
        <span>{page} / {pages}</span>
        {page < pages ? <Link prefetch={false} href={jtLedgerPath(filter, period, page + 1)}>{t("Próxima", "下一页")}</Link> : null}
      </nav> : null}
    </section>
    <p className={styles.note}>{t("Apenas pedidos J&T pagos no site. Cancelamentos, reembolsos, contestações, fretes cobrados à parte e retiradas pelo cliente ou por sua transportadora ficam fora do relatório.", "仅统计网站已付款 J&T 订单。排除取消、退款、付款争议、运费另收、到店自提及客户自安排运输的订单。")}</p>
  </>;
}
