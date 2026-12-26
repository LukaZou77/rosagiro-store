// Public wording only. This build flag never enables checkout or shipping services.
export const combinedFreightCopy = process.env.NEXT_PUBLIC_RG_FREIGHT_COPY === "combined-release";

export function hasSeparateFreightCopy(text: string) {
  return /(?:frete|entrega).{0,160}(?:separad|à parte|fora do site|depois da compra|após a compra|pelo atendimento|não (?:está |é )?inclu|não faz parte)|(?:cobrança separada|pagamento separado).{0,40}frete|(?:paga|pagamento|cobra|recebe|inclui).{0,60}(?:somente|apenas|só) (?:os |pelos )?produtos/iu.test(text);
}
