import { combinedFreightCopy } from "@/lib/freight-copy";
import { combinedShippingIntro, combinedMixedIntro, publicFreightGuide } from "@/lib/freight-public-content";
import type { Metadata } from "next";
import Link from "next/link";
import { IntentLink } from "@/components/IntentLink";
import { cache, Fragment } from "react";
import { notFound } from "next/navigation";
import { OptimizedProductImage } from "@/components/OptimizedProductImage";
import { PickupAddress } from "@/components/PickupLocation";
import { StoreShell } from "@/components/StoreShell";
import { StructuredData } from "@/components/StructuredData";
import { WhatsAppLink } from "@/components/WhatsAppLink";
import { getCategories } from "@/lib/catalog";
import { getGuideArticleBySlug, guideBodyParagraphs, getPublishedGuideArticles } from "@/lib/guide-articles";
import { breadcrumbJsonLd, guideArticleJsonLd, noIndexMetadata, storefrontMetadata } from "@/lib/seo";
import { getStoreProfile } from "@/lib/store-profile";
import { formatDatePtBr } from "@/lib/date-format";
import { buildGeneralWhatsAppHref } from "@/lib/whatsapp";

// Link only the reviewed paragraph. A later editorial change must not get an outdated insertion.
const guideAnchors: Readonly<Record<string, string>> = {
  "como-funciona-frete-e-retirada-no-atacado": combinedFreightCopy ? combinedShippingIntro : "O pagamento feito no site inclui somente os produtos. O frete não está incluído nesse pagamento e não é cobrado pelo site.",
  "como-montar-pedido-misto-atacado": combinedFreightCopy ? combinedMixedIntro : "Na RosaGiro, o pedido mínimo atual para compras no atacado é de R$ 500,00 em produtos. Você pode combinar categorias, itens e marcas diferentes no mesmo carrinho para alcançar esse valor. O frete não entra nesse mínimo nem no total pago pelo site.",
  "entenda-caixa-fechada-caixa-master-e-minimo-por-item": "Caixa master é uma embalagem maior, normalmente usada para reunir unidades ou caixas menores. Esse termo só vale quando estiver informado para o produto ou confirmado pelo atendimento. Uma caixa master não substitui automaticamente a caixa fechada e também não define um mínimo único para todo o catálogo."
};

function guideParagraph(slug: string, text: string, paragraphs: string[]) {
  // The published guide predates the pickup CEP. Only update the original address in that paragraph.
  const pickupPrefix = "A retirada pode ser feita na LA BELLA, ";
  const oldAddress = pickupPrefix + "Rua Paula Sousa, 529, Box A01, São Paulo - SP";
  if (slug === "como-funciona-frete-e-retirada-no-atacado" && text.startsWith(oldAddress + ", somente")) {
    return <p>{pickupPrefix}<PickupAddress />{text.slice(oldAddress.length)}</p>;
  }

  const original = <p>{text}</p>;
  if (text !== guideAnchors[slug] || paragraphs.indexOf(text) !== paragraphs.lastIndexOf(text)) return original;

  switch (slug) {
    case "como-montar-pedido-misto-atacado":
      return (
        <>
          {original}
          <p>Para começar, veja as opções de{" "}
          <Link href="/categoria/rosto" prefetch={false}>maquiagem para o rosto no atacado</Link>.</p>
          <p>{combinedFreightCopy ? "Para saber como calcular a entrega pelo CEP, consulte o" : "Para entender como a cotação é tratada depois da compra, consulte o"}{" "}
          <Link href="/guias/como-funciona-frete-e-retirada-no-atacado">guia sobre frete e retirada</Link>.</p>
        </>
      );
    case "como-funciona-frete-e-retirada-no-atacado": {
      const index = text.indexOf("frete");
      return <p>{text.slice(0, index)}<Link href="/entrega">frete</Link>{text.slice(index + "frete".length)}</p>;
    }
    case "entenda-caixa-fechada-caixa-master-e-minimo-por-item":
      return (
        <>
          {original}
          <p>Se você for combinar produtos e marcas no mesmo carrinho, veja como montar um{" "}
          <Link href="/guias/como-montar-pedido-misto-atacado">pedido misto</Link>.</p>
        </>
      );
    default:
      return original;
  }
}

type PageProps = {
  params: Promise<{ slug: string }>;
};

const loadGuide = cache(getGuideArticleBySlug);

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const article = await loadGuide(slug);
  if (!article) {
    return noIndexMetadata("Guia não encontrado", "Guia RosaGiro indisponível.");
  }

  return storefrontMetadata({
    title: publicFreightGuide(article).title,
    description: publicFreightGuide(article).excerpt,
    path: `/guias/${article.slug}`,
    image: article.coverImage,
    type: "article"
  });
}

export async function generateStaticParams() {
  const articles = await getPublishedGuideArticles();
  return articles.map((article) => ({ slug: article.slug }));
}

export default async function GuideArticlePage({ params }: PageProps) {
  const { slug } = await params;
  const [categories, storedArticle, storeProfile] = await Promise.all([
    getCategories(),
    loadGuide(slug),
    getStoreProfile()
  ]);

  if (!storedArticle) notFound();
  const article = publicFreightGuide(storedArticle);

  const whatsappHref = buildGeneralWhatsAppHref(`guia ${article.title}`, storeProfile.whatsapp);
  const paragraphs = guideBodyParagraphs(article.body);

  return (
    <StoreShell categories={categories}>
      <StructuredData
        data={[
          guideArticleJsonLd(article),
          breadcrumbJsonLd([
            { name: "Início", path: "/" },
            { name: "Guias", path: "/guias" },
            { name: article.title, path: `/guias/${article.slug}` }
          ])
        ]}
      />
      <article className="guide-article">
        <header className="guide-article-header">
          <p className="eyebrow">Guia RosaGiro</p>
          <h1>{article.title}</h1>
          <p>{article.excerpt}</p>
          <div className="hero-actions">
            <IntentLink className="button primary" href="/categoria/all">
              Ver catálogo
            </IntentLink>
            <WhatsAppLink className="button whatsapp" href={whatsappHref}>
              Tirar dúvida no WhatsApp
            </WhatsAppLink>
          </div>
        </header>

        {article.coverImage ? (
          <div className="guide-article-cover">
            <OptimizedProductImage
              src={article.coverImage}
              alt={article.coverImageAlt || article.title}
              fill
              priority
              sizes="(min-width: 960px) 820px, 92vw"
            />
          </div>
        ) : null}

        <div className="guide-article-body">
          {paragraphs.map((paragraph, index) => (
            <Fragment key={`${article.slug}-${index}`}>{guideParagraph(article.slug, paragraph, paragraphs)}</Fragment>
          ))}
        </div>

        <aside className="guide-article-editorial" aria-label="Informacoes editoriais">
          <h2>Como este guia foi preparado</h2>
          <dl>
            <div>
              <dt>Autor</dt>
              <dd>{article.authorName || "Equipe RosaGiro"}</dd>
            </div>
            {article.reviewerName && article.reviewedAt ? (
              <div>
                <dt>Revisão editorial</dt>
                <dd>
                  {article.reviewerName} em {formatDatePtBr(article.reviewedAt)}
                </dd>
              </div>
            ) : null}
            {article.sourceNotes ? (
              <div>
                <dt>Fontes e verificacao</dt>
                <dd className="guide-source-notes">{article.sourceNotes}</dd>
              </div>
            ) : null}
            <div>
              <dt>Atualizacao</dt>
              <dd>{formatDatePtBr(article.updatedAt)}</dd>
            </div>
          </dl>
        </aside>

        <footer className="guide-article-footer">
          <strong>Quer montar pedido com orientação?</strong>
          <p>Use o catálogo para combinar produtos e chame o atendimento para confirmar estoque, lote, validade e entrega.</p>
          <div className="hero-actions">
            <IntentLink className="button primary" href="/categoria/all">
              Comprar pelo catálogo
            </IntentLink>
            <WhatsAppLink className="button secondary" href={whatsappHref}>
              Falar com atendimento
            </WhatsAppLink>
          </div>
        </footer>
      </article>
    </StoreShell>
  );
}
