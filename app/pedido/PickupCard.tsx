import { WhatsAppLink } from "@/components/WhatsAppLink";
import type { orderPickupDisplay } from "@/lib/order-pickup-display";
import { buildWhatsAppBaseHref } from "@/lib/whatsapp";

type Props = {
  pickup: NonNullable<ReturnType<typeof orderPickupDisplay>>;
  orderNumber: string;
  whatsappPhone?: string | null;
  closed: boolean;
};

export function PickupCard({ pickup, orderNumber, whatsappPhone, closed }: Props) {
  const message = encodeURIComponent(`Oi, gostaria de combinar a retirada do pedido ${orderNumber}.`);
  return (
    <div className="address-match-card">
      <strong>{pickup.label}</strong>
      {!closed && <>
        <small>{pickup.instruction}</small>
        <WhatsAppLink className="button whatsapp" href={`${buildWhatsAppBaseHref(whatsappPhone)}?text=${message}`}>
          Combinar retirada pelo WhatsApp
        </WhatsAppLink>
      </>}
    </div>
  );
}
