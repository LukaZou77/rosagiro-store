import type { Metadata } from "next";
import { cache } from "react";
import { IntentLink } from "@/components/IntentLink";
import { OptimizedProductImage } from "@/components/OptimizedProductImage";
import { StoreShell } from "@/components/StoreShell";
import { getCategories } from "@/lib/catalog";
import { getPublishedGuideArticles } from "@/lib/guide-articles";
import { storefrontMetadata } from "@/lib/seo";

// Metadata and the list read the same public articles during one render.
const loadGuides = cache(() => getPublishedGuideArticles());

export async function generateMetadata(): Promise<Metadata> {
  const articles = await loadGuides();
  const metadata = storefrontMetadata({
    title: "Guias de compra para revenda",
    description: "Guias da RosaGiro para comprar cosméticos no atacado, montar pedidos de revenda e escolher categorias com mais segurança.",
    path: "/guias"
  });

  if (articles.length) return metadata;
  return {
    ...metadata,
    robots: {
      index: false,
      follow: true
    }
  };
}

export default async function GuidesPage() {
  const [categories, articles] = await Promise.all([getCategories(), loadGuides()]);

  return (
    <StoreShell categories={categories}>
      <section className="info-hero guide-hero">
        <p className="eyebrow">Guias RosaGiro</p>
        <h1>Conteúdo rápido para comprar melhor no atacado.</h1>
        <p>
          Artigos sobre categorias, reposição, pedido mínimo, entrega e cuidados para quem compra cosméticos para revenda.
        </p>
      </section>

      <section className="guide-list-section" aria-label="Guias publicados">
        {articles.length ? (
          <div className="guide-card-grid">
            {articles.map((article) => (
              <IntentLink className="guide-card" href={`/guias/${article.slug}`} key={article.slug}>
                <span className="guide-card-media">
                  {article.coverImage ? (
                    <OptimizedProductImage
                      src={article.coverImage}
                      alt={article.coverImageAlt || article.title}
                      fill
                      sizes="(min-width: 1440px) 416px, (min-width: 680px) 45vw, 104px"
                    />
                  ) : (
                    <span className="guide-card-placeholder">RG</span>
                  )}
                </span>
                <span className="eyebrow">Guia de compra</span>
                <strong>{article.title}</strong>
                <small>{article.excerpt}</small>
              </IntentLink>
            ))}
          </div>
        ) : (
          <div className="empty-state">
            <h2>Guias em preparação</h2>
            <p>Em breve a RosaGiro vai publicar orientações de compra, revenda e categorias de cosméticos.</p>
            <IntentLink className="button primary" href="/categoria/all">
              Ver catálogo
            </IntentLink>
          </div>
        )}
      </section>
    </StoreShell>
  );
}
