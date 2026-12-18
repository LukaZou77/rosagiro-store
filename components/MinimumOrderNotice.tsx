import Link from "next/link";
import { money } from "@/lib/money";
import { siteConfig } from "@/lib/site-config";

export function MinimumOrderNotice({
  subtotalCents,
  compact = false,
  requiresReview = false
}: {
  subtotalCents: number | null;
  compact?: boolean;
  requiresReview?: boolean;
}) {
  const minimum = siteConfig.wholesale.minimumOrderCents;
  const remaining = subtotalCents === null ? null : Math.max(0, minimum - subtotalCents);
  const progress = subtotalCents === null ? null : minimum > 0 ? Math.min(100, Math.round((subtotalCents / minimum) * 100)) : 100;
  const reached = remaining === 0;
  const remainingDescription = requiresReview ? "atingir o pedido mínimo" : "liberar o checkout de atacado";

  return (
    <section className={compact ? "minimum-order compact" : "minimum-order"} aria-label="Pedido mínimo">
      <div className="minimum-order-copy">
        <span>{siteConfig.wholesale.minimumOrderTitle}</span>
        <strong>{money(minimum)}</strong>
        {remaining !== null && <p>
          {reached
            ? requiresReview
              ? "Você atingiu o valor mínimo. Revise o pedido para continuar."
              : "Pedido mínimo para atacado atingido."
            : `Faltam ${money(remaining)} para ${remainingDescription}. Adicione mais itens ou fale com o atendimento.`}
        </p>}
      </div>
      {progress !== null && <div className="minimum-order-meter" aria-hidden="true">
        <span style={{ width: `${progress}%` }} />
      </div>}
      {!compact && !reached ? (
        <Link href="/categoria/all?sort=price-asc">Adicionar mais produtos</Link>
      ) : null}
    </section>
  );
}
