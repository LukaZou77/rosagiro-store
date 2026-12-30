import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AdminShell } from "@/components/AdminShell";
import { requireAdmin } from "@/lib/auth";
import { createAdminTranslator } from "@/lib/admin-i18n";
import { getAdminLocale } from "@/lib/admin-i18n-server";
import { listProposals } from "@/lib/proposal-store";
import { ProposalEditor } from "./ProposalEditor";

export default async function AdminProposalsPage() {
  const admin = await requireAdmin("/admin/propostas");
  const [locale, proposals] = await Promise.all([getAdminLocale(), listProposals()]);
  const t = createAdminTranslator(locale);
  return (
    <AdminShell adminName={admin.name}>
      <div className="admin-heading">
        <Link className="eyebrow" prefetch={false} href="/admin/pedidos"><ArrowLeft size={14} /> {t("Pedidos", "订单")}</Link>
        <h1>{t("Pedido por link", "代客选品")}</h1>
        <p>{t("Monte a lista para o cliente conferir. O pagamento só fica disponível depois que você liberar o link.", "先生成专属链接供客户核对，确认价格和库存后再开放付款。")}</p>
      </div>
      <ProposalEditor proposals={proposals} initialTime={new Date().getTime()} />
    </AdminShell>
  );
}
