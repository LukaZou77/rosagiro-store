import { combinedFreightCopy, hasSeparateFreightCopy } from "@/lib/freight-copy";
import { procurementGuideArticles } from "@/lib/procurement-guide-content";
import { infoPages, type InfoPageContent } from "@/lib/site-config";

// Adapt public presentation only. Keep stored articles, policy records and admin edits intact.
export function publicDeliveryPage<T extends InfoPageContent>(page: T): T {
  if (!combinedFreightCopy || page.slug !== "entrega") return page;
  const current = infoPages.shipping;
  const stale = page.sections.some(({ title, body }) => hasSeparateFreightCopy(title + " " + body));
  if (!stale && !hasSeparateFreightCopy(page.description)) return page;
  const additional = page.sections.filter(({ title, body }) =>
    !hasSeparateFreightCopy(title + " " + body) && !current.sections.some(section => section.title === title));
  return { ...page, description: current.description, sections: [...current.sections, ...additional] };
}

export const shippingGuideSlug = "como-funciona-frete-e-retirada-no-atacado";
export const mixedGuideSlug = "como-montar-pedido-misto-atacado";
export const combinedShippingIntro = "Informe seu CEP no carrinho para consultar o frete e o prazo estimado. Com a cotação disponível, você paga os produtos e o frete juntos.";
export const combinedMixedIntro = "Na RosaGiro, o pedido mínimo atual para compras no atacado é de R$ 500,00 em produtos. Você pode combinar categorias, itens e marcas diferentes no mesmo carrinho para alcançar esse valor. O frete não entra nesse mínimo, mas faz parte do total a pagar.";
const combinedShippingDetails = "Se mudar os produtos, as quantidades ou o CEP, confira a nova cotação antes de finalizar. Se o valor ou o prazo não aparecer, fale com a gente pelo WhatsApp.";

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
