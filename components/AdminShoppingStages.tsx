import { prisma } from "@/lib/db";
import { createAdminTranslator, type AdminLocale } from "@/lib/admin-i18n";
import { saoPauloDateKey } from "@/lib/admin-analytics-core";
import { shoppingStages, type ShoppingStage } from "@/lib/shopping-stages";

export async function AdminShoppingStages({ start, end, locale }: { start: string; end: string; locale: AdminLocale }) {
  const t = createAdminTranslator(locale);
  const rows = await prisma.$queryRaw<Array<{ stage: ShoppingStage; sessions: bigint }>>`
    SELECT "stage", COUNT(DISTINCT "sessionHash") AS sessions
    FROM "ShoppingStageDay"
    WHERE "eventDate" BETWEEN ${saoPauloDateKey(new Date(start))}::date AND ${saoPauloDateKey(new Date(end))}::date
    GROUP BY "stage"
  `.catch(() => null);
  const counts = new Map(rows?.map((row) => [row.stage, Number(row.sessions)]));

  return (
    <section className="admin-work-surface">
      <div className="admin-section-heading">
        <div><h2>{t("Etapas da compra", "购物流程")}</h2>
          <p>{t("Cada sessão conta uma vez por etapa no período selecionado. Os pedidos pagos aparecem no resumo acima.", "所选时段内，同一会话在每个步骤只计一次。已付款订单见上方经营摘要。")}</p>
        </div>
      </div>
      {rows === null ? <p role="status">{t("Estatísticas das etapas indisponíveis no momento.", "购物步骤统计暂时不可用。")}</p> : (
        <div className="admin-compact-table-wrap"><table>
          <thead><tr><th>{t("Etapa", "步骤")}</th><th>{t("Sessões", "会话数")}</th></tr></thead>
          <tbody>{(Object.keys(shoppingStages) as ShoppingStage[]).map((stage) => {
            const [portuguese, chinese] = shoppingStages[stage];
            return <tr key={stage}><td>{t(portuguese, chinese)}</td><td>{(counts.get(stage) || 0).toLocaleString(locale)}</td></tr>;
          })}</tbody>
        </table></div>
      )}
    </section>
  );
}
