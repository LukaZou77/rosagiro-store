import { collectionPaymentNote, combinedFreightCopy, separateDeliveryCopy } from "@/lib/freight-copy";
import { procurementGuideArticles } from "@/lib/procurement-guide-content";
import { separateFreightNotice } from "@/lib/freight-policy";
import { infoPages, type InfoPageContent } from "@/lib/site-config";

// Match the published defaults and the older seed and migration by full text.
const oldDescriptions = new Set([
  "Entrega para todo o Brasil. O pagamento no site inclui somente os produtos; o frete é calculado e cobrado separadamente após sua aprovação.",
  separateDeliveryCopy.description,
  "Informações iniciais sobre entrega nacional e modalidades de frete para pedidos no Brasil."
]);
const oldBodies = new Set([
  separateFreightNotice,
  "Enviamos para todo o Brasil com cotação por CEP. O valor e o prazo podem variar conforme endereço, peso, volume, modalidade disponível e cobertura logística no momento do pedido.",
  separateDeliveryCopy.methods,
  separateDeliveryCopy.payment,
  separateDeliveryCopy.coverage,
  "Enviamos para todo o Brasil. Para combinar retirada, transportadora ou excursão, fale com a gente pelo WhatsApp antes de finalizar o pedido.",
  "Informe seu CEP no carrinho. Quando houver cotação, você verá o frete e o total a pagar pelos produtos e pela entrega. O frete não conta para o pedido mínimo.",
  "Enviamos para todo o Brasil com cotação por CEP no checkout. Retirada local, transportadora e excursão continuam como opções de consulta pelo WhatsApp.",
  "O checkout consulta a Melhor Envio em tempo real, com origem em Sao Paulo, e inclui o frete escolhido no total antes do pagamento.",
  "As opcoes dependem do CEP, peso, dimensoes e servicos habilitados. Sem cotacao valida, o pedido de entrega nao segue para pagamento.",
  "Algumas regiões podem exigir confirmação de cobertura, prazo, seguro, imposto ou taxa adicional pelo WhatsApp antes do envio."
]);

export function publicDeliveryPage<T extends InfoPageContent>(page: T): T {
  if (!combinedFreightCopy || page.slug !== "entrega") return page;
  const current = infoPages.shipping;
  const description = oldDescriptions.has(page.description) ? current.description : page.description;
  const retained = page.sections.filter(({ body }) => !oldBodies.has(body.trim()));
  if (retained.length === page.sections.length) {
    return page.description === description ? page : { ...page, description };
  }
  const missing = current.sections.filter(section => !retained.some(({ body }) => body === section.body));
  return { ...page, description, sections: [...missing, ...retained] };
}

export const shippingGuideSlug = "como-funciona-frete-e-retirada-no-atacado";
export const mixedGuideSlug = "como-montar-pedido-misto-atacado";
export const combinedShippingIntro = "Informe seu CEP no carrinho para consultar o frete e o prazo estimado da J&T Express. Com a cotação disponível, você paga os produtos e o frete juntos no site.";
export const combinedMixedIntro = "Na RosaGiro, o pedido mínimo atual para compras no atacado é de R$ 500,00 em produtos. Você pode combinar categorias, itens e marcas diferentes no mesmo carrinho para alcançar esse valor. O frete da J&T entra no total a pagar, mas não conta para o pedido mínimo.";
const combinedShippingDetails = "Se mudar os produtos, as quantidades ou o CEP, confira a nova cotação antes de finalizar. Se o valor ou o prazo não aparecer, fale com a gente pelo WhatsApp.\n\n" + collectionPaymentNote;

type PublicGuide = { slug: string; title: string; excerpt: string; sourceNotes?: string | null; body?: string };

export function publicFreightGuide<T extends PublicGuide>(article: T): T {
  if (!combinedFreightCopy) return article;
  const original = procurementGuideArticles.find(guide => guide.slug === article.slug);
  if (!original) return article;
  const result = { ...article };
  if (article.sourceNotes === original.sourceNotes) {
    result.sourceNotes = "Consulte as condições de entrega no carrinho e na página de entrega da RosaGiro.";
  }
  const shipping = article.slug === shippingGuideSlug;
  if (!shipping && article.slug !== mixedGuideSlug) return result;
  if (shipping && article.title === original.title) result.title = "Frete e retirada no atacado: como funciona";
  if (shipping && article.excerpt === original.excerpt) {
    result.excerpt = "Veja como calcular o frete pelo CEP no carrinho e como agendar a retirada na LA BELLA.";
  }
  if (article.body) {
    const [first, second] = original.body.split("\n\n");
    result.body = article.body.split(/(\r?\n(?:\r?\n)+)/).map(paragraph => {
      if (paragraph.trim() === first) return shipping ? combinedShippingIntro : combinedMixedIntro;
      if (shipping && paragraph.trim() === second) return combinedShippingDetails;
      return paragraph;
    }).join("");
  }
  return result;
}
