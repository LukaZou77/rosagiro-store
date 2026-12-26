import { isCollectionStatus } from "./freight-policy";

export function orderPickupDisplay(status: string, locale = "pt-BR") {
  if (!isCollectionStatus(status)) return null;
  const carrier = status === "CUSTOMER_CARRIER";
  const label = locale === "zh-CN"
    ? (carrier ? "客户自安排运输" : "到店自提")
    : (carrier ? "Transporte por sua conta" : "Retirada na loja");
  return {
    label,
    instruction: carrier
      ? "Combine a retirada pelo WhatsApp antes de enviar a transportadora ou a excursão. Pague o transporte diretamente a quem você contratar."
      : "Combine a data e o horário pelo WhatsApp antes de ir à loja.",
    adminInstruction: carrier
      ? "Combine a retirada com o cliente pelo WhatsApp antes da chegada da transportadora ou excursão."
      : "Combine a data e o horário da retirada com o cliente pelo WhatsApp.",
    adminInstructionZh: carrier
      ? "请在客户安排的运输公司或接货团到店前，通过 WhatsApp 确认取货时间。"
      : "请提前通过 WhatsApp 与客户确认到店取货时间。"
  };
}
