"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createAdminTranslator } from "@/lib/admin-i18n";
import { getAdminLocale } from "@/lib/admin-i18n-server";
import { orderDetailFeedbackPath, orderListReturnPath } from "@/lib/admin-order-navigation";
import { requireAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { recordJtDispatch } from "@/lib/jt-dispatch-store";
import { jtDispatchAccess } from "@/lib/jt-dispatch-access";

export async function saveJtDispatchAction(form: FormData) {
  const orderNumber = String(form.get("orderNumber") || "").trim();
  const detail = `/admin/pedidos/${encodeURIComponent(orderNumber)}`;
  const returnTo = orderListReturnPath(form.get("returnTo"));
  const admin = await requireAdmin(returnTo === "/admin/pedidos" ? detail : `${detail}?${new URLSearchParams({ returnTo })}`);
  const { enabled, simulation } = jtDispatchAccess();
  if (!orderNumber || !enabled) redirect("/admin/pedidos");
  const t = createAdminTranslator(await getAdminLocale());
  const messages = {
    stale: t("O pedido mudou. Confira os dados atuais antes de salvar.", "订单有变动，请核对最新记录后再保存。"),
    unavailable: t("Confira o pagamento e o status do pedido antes de registrar o envio.", "请先核对付款和订单状态。"),
    tracking: t("Use de 4 a 120 letras ou números. O hífen só pode aparecer no meio do código.", "运单号需为 4 至 120 位英文字母或数字，短横线只能用在中间。"),
    cost: t("Informe um valor positivo com até duas casas decimais, como 25,90. Se ainda não souber, deixe em branco.", "实付运费须大于零，最多两位小数，例如 25,90。未知时请留空。"),
    clear: t("Para retirar o custo, apague o valor e marque a confirmação.", "删除已录成本需清空金额并勾选确认。"),
    duplicate: t("Este código já pertence a outro pedido. Confira o rastreio na J&T.", "此运单号已用于其他订单，请核对。")
  };

  const result = await recordJtDispatch(prisma, form, admin.id, simulation);

  if (result) redirect(orderDetailFeedbackPath(detail, "error", messages[result], returnTo));
  for (const path of ["/admin", "/admin/frete", "/admin/pedidos", detail, `/pedido/${encodeURIComponent(orderNumber)}`]) revalidatePath(path);
  redirect(orderDetailFeedbackPath(detail, "saved", "1", returnTo));
}
