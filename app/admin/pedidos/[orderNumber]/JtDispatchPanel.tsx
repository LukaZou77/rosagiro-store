import Link from "next/link";
import { saveJtDispatchAction } from "@/app/admin/jt-dispatch-actions";
import { AdminProductSubmitButton } from "@/components/AdminProductSubmitButton";
import { createAdminTranslator, type AdminLocale } from "@/lib/admin-i18n";
import { formatAdminDateTime } from "@/lib/date-format";
import { prisma } from "@/lib/db";
import { jtRevisionChanges } from "@/lib/jt-dispatch";
import { money } from "@/lib/money";
import styles from "../../frete/jt.module.css";
import panel from "./jt-dispatch.module.css";

const historyLimit = 10;

type Props = {
  order: { id: string; orderNumber: string; status: string; shippingCents: number };
  returnTo: string;
  locale: AdminLocale;
  settled: boolean;
  simulation: boolean;
};

export async function JtDispatchPanel({ order, returnTo, locale, settled, simulation }: Props) {
  const t = createAdminTranslator(locale);
  const dispatch = await prisma.jtDispatch.findUnique({
    where: { orderId: order.id },
    include: { revisions: { orderBy: { version: "desc" }, take: historyLimit + 1 } }
  });
  const history = dispatch?.revisions.slice(0, historyLimit) ?? [];
  const admins = history.length ? await prisma.adminUser.findMany({
    where: { id: { in: [...new Set(history.map(row => row.adminId))] } },
    select: { id: true, name: true }
  }) : [];
  const names = new Map(admins.map(admin => [admin.id, admin.name]));
  const labels = {
    created: t("Rastreio registrado", "录入运单"),
    tracking: t("Rastreio corrigido", "更正运单号"),
    added: t("Custo informado", "补录成本"),
    corrected: t("Custo corrigido", "更正成本"),
    cleared: t("Custo removido", "清空成本"),
    status: t("Status atualizado", "更新发货状态"),
    snapshot: t("Registro salvo", "保存记录")
  };
  const shipped = order.status === "SHIPPED";
  const cost = dispatch?.actualCostCents;
  const difference = cost == null ? null : order.shippingCents - cost;
  const pending = t("A conferir", "待核对");
  return (
    <section id="jt-envio" className={`admin-panel ${styles.dispatch}`} aria-labelledby="jt-heading">
      <div className={styles.heading}>
        <h2 id="jt-heading">{t("Envio pela J&T", "J&T 发货")}{simulation ? t(" · Simulação local", " · 本机模拟") : ""}</h2>
        <Link href="/admin/frete" prefetch={false}>{t("Ver fretes", "运费统计")}</Link>
      </div>
      {!settled ? <p>{t("Registro indisponível. Confira o pagamento e o status do pedido. Este pedido está fora do cálculo do frete recebido.", "暂不可录入，请核对付款和订单状态。该单不计入运费实收统计。")}</p> : <>
        <div className={panel.stage}>
          <strong>{shipped ? t("Entregue à J&T", "已交给 J&T") :
            dispatch ? t("Rastreio salvo · Aguardando entrega à J&T", "已录运单 · 待交运") :
              t("Aguardando rastreio", "待录入运单")}</strong>
          <span>{simulation ? t("Use apenas dados fictícios. Não faça um envio real.", "仅限测试数据，请勿实际寄件。") :
            t("O registro é manual. Salvar aqui não cria um envio na J&T.", "手工录入，保存不会在 J&T 创建寄件单。")}</span>
        </div>
        <dl className={styles.summary}>
          <div><dt>{t("Frete recebido", "已收运费")}</dt><dd>{money(order.shippingCents)}</dd></div>
          <div><dt>{t("Pago à J&T", "实付 J&T")}</dt><dd>{cost == null ? pending : money(cost)}</dd></div>
          <div><dt>{t("Diferença bruta", "运费毛差额")}</dt><dd className={(difference ?? 0) < 0 ? styles.loss : undefined}>{difference == null ? "—" : money(difference)}</dd></div>
        </dl>
        <form key={dispatch?.version ?? 0} action={saveJtDispatchAction} className={`admin-form-grid ${styles.form}`}>
          <input type="hidden" name="orderId" value={order.id} />
          <input type="hidden" name="orderNumber" value={order.orderNumber} />
          <input type="hidden" name="expectedStatus" value={order.status} />
          <input type="hidden" name="dispatchVersion" value={dispatch?.version ?? 0} />
          <input type="hidden" name="returnTo" value={returnTo} />
          <label>{t("Código de rastreio J&T", "J&T 运单号")}
            <input name="trackingCode" autoComplete="off" defaultValue={dispatch?.trackingCode} required minLength={4} maxLength={120} />
            <small>{t("Ao salvar, o cliente já poderá ver o código no pedido.", "保存后，客户即可在订单内看到运单号。")}</small>
          </label>
          <label>{t("Valor pago à J&T (R$)", "实付 J&T 运费（R$）")}
            <input name="actualCost" inputMode="decimal" autoComplete="off" maxLength={11} pattern="[0-9]{1,8}([,.][0-9]{1,2})?" placeholder="25,90" defaultValue={cost == null ? "" : (cost / 100).toFixed(2).replace(".", ",")} />
            <small>{cost == null ? t("Uso interno. Deixe em branco até saber o custo. Sem ele, a diferença não é calculada.", "仅后台可见。未知请留空，补录后才计算毛差额。") :
              t("Uso interno. A correção não altera o valor pago pelo cliente.", "仅后台可见。更正成本不会改变客户实付金额。")}</small>
          </label>
          <div className={`admin-form-span-2 ${styles.footer}`}>
            <div>
              {!shipped ? <label><input type="checkbox" name="shipped" value="1" autoComplete="off" />{t("Já entreguei à J&T. Marcar como enviado.", "已交给 J&T，标记为已发货。")}</label> : null}
              {cost != null ? <label><input type="checkbox" name="clearCost" value="1" autoComplete="off" />{t("Apaguei o valor e confirmo a remoção do custo.", "已清空金额，确认移除已记录的成本。")}</label> : null}
            </div>
            <AdminProductSubmitButton className="button primary" label={t("Salvar envio", "保存发货记录")} />
          </div>
        </form>
      </>}
      {dispatch ? <details className={styles.history}>
        <summary>{t("Histórico de alterações", "修改记录")} · {dispatch.version}</summary>
        <ol className={panel.revisions}>
          {history.map((row, index) => <li key={row.version}>
            <strong>#{row.version} · {jtRevisionChanges(row, dispatch.revisions[index + 1]).map(change => labels[change]).join(" · ")}</strong>
            <span>{row.trackingCode} · {row.actualCostCents === null ? pending : money(row.actualCostCents)}</span>
            <small>{names.get(row.adminId) || t("Administrador", "管理员")} · {formatAdminDateTime(row.createdAt, "—", locale)}</small>
          </li>)}
        </ol>
        {dispatch.revisions.length > historyLimit ? <small>{t("Últimos 10 registros.", "仅展示最新 10 条记录。")}</small> : null}
      </details> : null}
    </section>
  );
}
