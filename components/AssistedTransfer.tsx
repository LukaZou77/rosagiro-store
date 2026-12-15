import { WhatsAppLink } from "@/components/WhatsAppLink";
import { buildTransferWhatsAppHref } from "@/lib/whatsapp";

export function AssistedTransfer({ orderNumber, whatsappPhone }: {
  orderNumber: string;
  whatsappPhone?: string | null;
}) {
  return (
    <div className="assisted-transfer">
      <p role="status">
        Envie a mensagem pelo WhatsApp. Vamos confirmar o estoque e o frete antes de passar os dados para a transferência.
      </p>
      <WhatsAppLink className="button whatsapp" href={buildTransferWhatsAppHref(orderNumber, whatsappPhone)}>
        Finalizar pelo WhatsApp
      </WhatsAppLink>
    </div>
  );
}
