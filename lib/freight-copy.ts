// Public wording only. This build flag never enables checkout or shipping services.
export const combinedFreightCopy = process.env.NEXT_PUBLIC_RG_FREIGHT_COPY === "combined-release";

export const collectionPaymentNote = "Na retirada na loja ou com transporte por sua conta, você paga à loja só os produtos. Se contratar uma transportadora ou excursão, pague o frete diretamente a quem fizer o transporte.";
export const pickupAndCarrierNote = collectionPaymentNote + " Depois de comprar, confirme pelo WhatsApp se o pedido está pronto e combine o horário antes da retirada.";

export const separateDeliveryCopy = {
  description: "Informações sobre entrega nacional e cobrança separada do frete para pedidos no Brasil.",
  methods: "Enviamos para todo o Brasil. O checkout coleta o endereço, mas recebe somente o pagamento dos produtos; o frete é calculado e cobrado separadamente pelo atendimento. Retirada local, transportadora e excursão continuam sob consulta pelo WhatsApp.",
  payment: "Após a compra, o atendimento calcula o frete conforme o peso e as dimensões reais do pacote. O valor é informado ao cliente e cobrado fora do site somente depois de sua aprovação.",
  coverage: "Cobertura, prazo e valor dependem do CEP, do peso, das dimensões e dos serviços disponíveis. O envio só é contratado depois que o cliente aprova o frete calculado pelo atendimento."
};

// Only replace the former store defaults. Other notes may describe local arrangements.
const oldShippingNotes = new Set([
  separateDeliveryCopy.methods,
  separateDeliveryCopy.payment,
  separateDeliveryCopy.coverage,
  "Enviamos para todo o Brasil com cotação por CEP. Algumas regiões podem exigir confirmação de cobertura, prazo, seguro ou taxa adicional pelo WhatsApp.",
  "Anjun D2D Pickup, transportadora e excursão serão confirmadas antes do envio.",
  "Anjun D2D Pickup, transportadora e excursao serao confirmadas antes do envio.",
  "Transportadora, entrega padrão e excursão serão confirmadas antes do envio.",
  "Transportadora, entrega padrao e excursao serao confirmadas antes do envio."
]);

export function publicShippingNote(note: string) {
  if (!combinedFreightCopy) return note;
  return note.split(/\r?\n/).filter(line =>
    !oldShippingNotes.has(line.trim()) && !(/frete/i.test(line) && hasSeparateFreightCopy(line))
  ).join("\n").trim();
}

export function hasSeparateFreightCopy(text: string) {
  return /(?:frete|entrega).{0,160}(?:separad|à parte|fora do site|depois da compra|após a compra|pelo atendimento|não (?:está |é )?inclu|não faz parte)|(?:cobrança separada|pagamento separado).{0,40}frete|(?:paga|pagamento|cobra|recebe|inclui).{0,60}(?:somente|apenas|só) (?:os |pelos )?produtos/iu.test(text);
}
