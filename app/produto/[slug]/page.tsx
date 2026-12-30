import { ShoppingTools } from "@/components/ShoppingLibrary";
import { ProductCartProgressSlot, ReturnToResults } from "@/components/StoreEnhancements";
import { verifiedOrderCopy } from "@/lib/verified-order-copy";
import { reviewedSearchMetadata } from "@/lib/reviewed-search-metadata";
import type { Metadata } from "next";
import Link from "next/link";
import { IntentLink } from "@/components/IntentLink";
import { ArrowRight } from "lucide-react";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ReferenceBoxPicker, referenceInquiry } from "@/components/ReferenceBoxes";
import { hasReferenceBoxes, referenceBoxes } from "@/lib/catalog-boxes";
import { AddToCartButton } from "@/components/AddToCartButton";
import { CartCompletionRecommendations } from "@/components/CartCompletionRecommendations";
import { ProductCard } from "@/components/ProductCard";
import { shouldDisplayProductBrand } from "@/components/ProductBrandDisplay";
import buyingStyles from "@/components/ProductBuying.module.css";
import { ProductAnalyticsTracker } from "@/components/ProductAnalyticsTracker";
import { storefrontGallery, storefrontPhoto } from "@/lib/consultation-photos";
import { ProductGallery } from "@/components/ProductGallery";
import { StreamedMediaReady } from "@/components/StoreMediaFeedback";
import { ProductPackagePrice } from "@/components/ProductPackagePrice";
import { StoreShell } from "@/components/StoreShell";
import { StoreTrustSignals } from "@/components/StoreTrustSignals";
import { StructuredData } from "@/components/StructuredData";
import { WhatsAppLink } from "@/components/WhatsAppLink";
import { getCartCompletionRecommendations } from "@/lib/cart-completion";
import { getCategories, getProduct, getProductCanonicalSlug, getRecommendationProducts, getRelatedProducts } from "@/lib/catalog";
import { verifiedInquiryPrice, needsMinimumReview, amoraShadeLink, historicalPhotoNotice, requiresCatalogConfirmation, reviewedProductDetail, reviewedWholesaleText } from "@/lib/catalog-review";
import { customerDisplayText } from "@/lib/display-text";
import { money } from "@/lib/money";
import { reviewedPackageLabel } from "@/lib/reviewed-package-label";
import { cartContentsLabel, isKitDisplay, isSingleFiveLot, isStoreSalesLot, salesLotNote, salesTermsForDisplay } from "@/lib/store-sales-lot";
import { productDetailGalleryState, productDetailPurchaseNotice, productDetailServiceCards } from "@/lib/product-detail-standard";
import { productOrderQuantityLimit, productStockLabel, productStockTone } from "@/lib/product-conversion";
import { reviewedCopy } from "@/lib/product-copy-reviewed";
import { orderProductDetailImages } from "@/lib/product-package-images";
import {
  productCommercialSummary,
  productEditorialDescription,
  productWholesalePackagePieces,
  productWholesalePackagePriceCents,
  productPromotionPricing,
  productWholesaleLines
} from "@/lib/product-wholesale";
import { breadcrumbJsonLd, noIndexMetadata, productJsonLd, productMetaDescription, storefrontMetadata } from "@/lib/seo";
import { siteConfig } from "@/lib/site-config";
import { isProductStockConsultationRequired, isSourceCatalogConsultationProduct, sourceCatalogPriceLabel } from "@/lib/source-catalog-product";
import { getStoreProfile, storeTrustSignals } from "@/lib/store-profile";
import { buildProductWhatsAppHref } from "@/lib/whatsapp";
import { catalogUnitPrice } from "@/lib/product-wholesale";

type PageProps = {
  params: Promise<{ slug: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const product = await getProduct(slug);
  if (!product || !product.active) {
    return noIndexMetadata("Produto", "Produto RosaGiro indisponível.");
  }

  const boxes = referenceBoxes(product);
  const title = shouldDisplayProductBrand(product.brand.name) && !product.name.toLowerCase().includes(product.brand.name.toLowerCase())
    ? `${product.name} | ${product.brand.name}` : product.name;
  const description = boxes?.description ?? (hasReferenceBoxes(product.slug) && !requiresCatalogConfirmation(product)
    ? "Consulte nossa equipe para confirmar a referência, o preço e a quantidade por caixa."
    : productMetaDescription(product));
  const metadata = storefrontMetadata({
    title,
    description,
    path: `/produto/${await getProductCanonicalSlug(product)}`,
    image: boxes?.available[0]?.image ?? storefrontPhoto(product, product.image)
  });
  return { ...metadata, ...reviewedSearchMetadata(product, title, metadata.description ?? description) };
}

async function ProductRecommendations({
  categorySlug,
  productName,
  productSlug,
  whatsappPhone
}: {
  categorySlug: string;
  productName: string;
  productSlug: string;
  whatsappPhone: string;
}) {
  const recommendationProducts = await getRecommendationProducts({ categorySlug, excludeSlug: productSlug, take: 32 });
  const completionRecommendations = getCartCompletionRecommendations(
    recommendationProducts,
    [{ slug: productSlug, quantity: 1 }],
    {
      currentCategorySlug: categorySlug,
      excludeSlug: productSlug,
      limit: 4
    }
  );

  if (completionRecommendations.length) {
    return (
      <section className="section" data-rg-streamed-media="">
        <CartCompletionRecommendations
          recommendations={completionRecommendations}
          openDrawerOnAdd
          title={siteConfig.productConversion.completionTitle}
          body={requiresCatalogConfirmation({ slug: productSlug }) ? "Veja outros produtos desta categoria." : `Combine ${productName} com itens em estoque para aproximar sua lista do pedido mínimo.`}
        />
        <StreamedMediaReady />
      </section>
    );
  }

  const related = await getRelatedProducts(categorySlug, productSlug);
  return (
    <section className="section" data-rg-streamed-media="">
      <div className="section-heading">
        <p className="eyebrow">Completar pedido</p>
        <h2>Tambem nesta categoria</h2>
      </div>
      <div className="product-grid compact">
        {related.map((item) => (
          <ProductCard product={item} whatsappPhone={whatsappPhone} key={item.slug} />
        ))}
      </div>
      <StreamedMediaReady />
    </section>
  );
}

export default async function ProductPage({ params }: PageProps) {
  const { slug } = await params;
  const [product, categories, storeProfile] = await Promise.all([getProduct(slug), getCategories(), getStoreProfile()]);
  if (!product || !product.active) notFound();
  const canonicalSlug = await getProductCanonicalSlug(product);

  const boxes = referenceBoxes(product);
  const quantity = productOrderQuantityLimit(product);
  const family = hasReferenceBoxes(product.slug);
  const held = requiresCatalogConfirmation(product) || (family && !boxes);
  const shadeLink = held ? await amoraShadeLink(product, getProduct) : null;
  const consultationOnly = isProductStockConsultationRequired(product);
  const stockLabel = productStockLabel(product);
  const stockTone = productStockTone(product);
  const activeSkus = product.skus.filter((sku) => sku.active).sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  const whatsappHref = family && !held ? referenceInquiry(product, storeProfile.whatsapp, undefined, boxes?.storeLot) : buildProductWhatsAppHref(product, storeProfile.whatsapp);
  const trustSignals = storeTrustSignals(storeProfile);
  const skuImages = activeSkus.map((sku) => sku.image).filter((image): image is string => Boolean(image));
  const { gallery: sourceGallery, description: editorialDescription } = boxes ? {
    gallery: [...new Set(boxes.available.map(option => option.image))],
    description: boxes.description
  } : reviewedProductDetail(
    product.slug,
    orderProductDetailImages(product.image, product.gallery, skuImages),
    verifiedOrderCopy(product, productEditorialDescription(product.descriptionPt), !consultationOnly && quantity >= (productWholesalePackagePieces(product) ?? Infinity)) || reviewedCopy(product)
  );
  const gallery = storefrontGallery(product, sourceGallery);
  const galleryState = productDetailGalleryState(gallery);
  const serviceCards = productDetailServiceCards();
  const packagePieces = productWholesalePackagePieces(product);
  const packagePriceCents = productWholesalePackagePriceCents(product);
  const promotion = held ? null : productPromotionPricing(product);
  const available = Boolean(!family && !consultationOnly && packagePieces && packagePriceCents && quantity >= packagePieces);
  const wholesaleLines = productWholesaleLines({
    ...product,
    wholesalePackage: boxes?.storeLot
      ? boxes.lotText ?? "Lote de venda da RosaGiro com 12 pacotes da mesma referência. Cada pacote contém 25 lenços."
      : family && !held
      ? (boxes?.available.length ? "Caixas fechadas por referência. Confira o total de cada caixa antes de adicionar ao carrinho."
        : "Confirme o preço e a quantidade por caixa pelo WhatsApp.")
      : (available && !product.promotionEnabled && reviewedPackageLabel(product, packagePieces, packagePriceCents)) ||
        salesTermsForDisplay(product.slug, reviewedWholesaleText(product, packagePieces, packagePriceCents), packagePieces, packagePriceCents)
  }).map((line) =>
    promotion && line.key === "wholesalePackage" && packagePieces
      ? { ...line, value: `Embalagem com ${packagePieces} ${packagePieces === 1 ? "unidade" : "unidades"} · ${money(promotion.promotionPackagePriceCents)} por embalagem`, fallback: false }
      : line
  );
  const singleFive = !family && !held && isSingleFiveLot(product.slug, packagePieces, packagePriceCents);
  const pendingMinimum = held && needsMinimumReview(product.slug);
  const storeLot = !family && !consultationOnly && isStoreSalesLot({ slug: product.slug, packagePieces, packagePriceCents });
  const purchaseNotice = productDetailPurchaseNotice({ consultationOnly, packagePieces, packagePriceCents });
  const packageOrderable = available;
  const inquiryPrice = verifiedInquiryPrice(product);
  const displayPrice = !consultationOnly && packagePieces && packagePriceCents
    ? catalogUnitPrice(product, packagePriceCents, packagePieces)
    : product.priceCents;
  const showBrand = shouldDisplayProductBrand(product.brand.name);
  const priceLabel = isSourceCatalogConsultationProduct(product)
    ? sourceCatalogPriceLabel(product.wholesalePackage)
    : siteConfig.productConversion.priceLabel;
  const shoppingItem = {
    slug: product.slug,
    code: family ? "" : activeSkus.length === 1 ? activeSkus[0].code : product.mpn || "",
    name: product.name,
    available: available && !held,
    consultation: family || held || consultationOnly || !packagePieces || !packagePriceCents,
    family
  };
  const productStructuredData = family ? null : productJsonLd(product, canonicalSlug);
  const variants = boxes?.available.flatMap(box => {
    const data = productJsonLd({
      ...product, name: product.name + " · " + box.sku.code + " (" + box.label + ")",
      image: box.image, gallery: [box.image],
      skus: product.skus.filter(s => s.id === box.sku.id).map(s => ({ ...s, image: box.image })),
      mpn: !box.sku.id || boxes.sameOption || /^(?:EUSOU-GEL-|MATTO-FPS30-)/.test(box.sku.code) ? null : box.sku.code, gtin: null,
      descriptionPt: boxes.storeLot ? boxes.description : boxes.description + " Caixa com " + boxes.packing + ".",
      baseBoxPieces: boxes.units, baseBoxPriceCents: box.total
    }, canonicalSlug);
    if (!data) return [];
    const url = data.url + "#" + box.id;
    return [{ ...data, sku: box.sku.code, "@id": url, url, offers: { ...data.offers, url } }];
  });

  return (
    <StoreShell categories={categories}>
      <ProductAnalyticsTracker
        slug={product.slug}
        item={{
          name: product.name,
          brand: product.brand.name,
          category: product.category.label,
          priceCents: held || boxes ? undefined : displayPrice
        }}
      />
      <StructuredData
        data={[
          ...(variants ?? (productStructuredData ? [productStructuredData] : [])),
          breadcrumbJsonLd([
            { name: "Início", path: "/" },
            { name: product.category.label, path: `/categoria/${product.category.slug}` },
            { name: product.name, path: `/produto/${canonicalSlug}` }
          ])
        ]}
      />
      <section className="product-detail">
        <div className="product-media">
          <ProductGallery images={gallery} productName={product.name} />
          {galleryState.count > 0 ? (
            <div className="product-media-standard">
              <strong>{galleryState.label}</strong>
              <span>{held ? "Peça uma foto da embalagem atual pelo WhatsApp." : galleryState.isRich ? siteConfig.productConversion.galleryRichHint : siteConfig.productConversion.galleryLeanHint}</span>
            </div>
          ) : null}
        </div>
        <div className="product-info">
          <div className="rg-detail-heading">
            <div className="rg-detail-trail">
              <ReturnToResults />
              <IntentLink className="back-link" href={`/categoria/${product.category.slug}`}>
                Voltar para {product.category.label}
              </IntentLink>
            </div>
            <ShoppingTools {...shoppingItem} detail placement="heading" />
          </div>
          <p className="eyebrow">
            {showBrand ? (
              <>
                <IntentLink className="product-brand-link" href={`/marcas/${product.brand.slug}`}>
                  {product.brand.name}
                </IntentLink>{" "}
                /{" "}
              </>
            ) : null}
            {product.subcategory}
          </p>
          <h1>{product.name}</h1>
          {promotion ? <p className={buyingStyles.promotionDetail}>Oferta · de <del>{money(promotion.regularPackagePriceCents)}</del> por embalagem</p> : null}
          {!boxes && !held && (!packagePieces || !packagePriceCents) ? (
            <>
              <p className="description product-commercial-summary">{productCommercialSummary(product)}</p>
              <div className="price-line wholesale-price-line">
                <span>{priceLabel}</span>
                <strong>{money(displayPrice)}</strong>
              </div>
            </>
          ) : null}
          <div className={`purchase-panel ${available || boxes?.available.length ? "" : "is-unavailable"}`}>
            <div className={held ? `purchase-panel-heading ${buyingStyles.consultHeading}` : "purchase-panel-heading"}>
              <span>{siteConfig.productConversion.detailPanelTitle}</span>
              <strong className={`stock-text ${boxes?.available.length ? "ready" : held || family ? "consultation" : stockTone}`}>{boxes?.available.length ? "Por referência" : held || family ? "Sob consulta" : stockLabel}</strong>
            </div>
            {boxes ? (
              <ReferenceBoxPicker product={product} boxes={boxes} phone={storeProfile.whatsapp} limit={quantity} />
            ) : held ? (
              <>
                {inquiryPrice ? (
                  <p><strong>{money(inquiryPrice)} por unidade</strong> · Pedido mínimo de 10 caixas. Confirme a quantidade por caixa pelo WhatsApp.</p>
                ) : <p>{historicalPhotoNotice(product.slug) ?? "Confirme o preço e a quantidade por embalagem com a nossa equipe."}</p>}
                <WhatsAppLink inquiry={shoppingItem} href={whatsappHref} className={`button whatsapp ${buyingStyles.consultDetail}`}>
                  Consultar estoque no WhatsApp
                </WhatsAppLink>
                {shadeLink ? (
                  <Link className={buyingStyles.shadeLink} href={shadeLink} prefetch={false}>
                    <b>Ver Base Matte Amora PINK21 CS6943</b>
                    <small>Esta versão tem uma seleção diferente de tons.</small>
                    <ArrowRight aria-hidden="true" size={18} />
                  </Link>
                ) : null}
              </>
            ) : (
              <>
                <ProductPackagePrice
                  className={buyingStyles.packagePrice}
                  packagePieces={packagePieces}
                  packagePriceCents={packagePriceCents}
                  unitPriceCents={displayPrice}
                  kitDisplay={isKitDisplay(product.slug, packagePieces)}
                  unitPriceLabel={isKitDisplay(product.slug, packagePieces) ? "Por kit" : consultationOnly ? priceLabel : undefined}
                />
                <div className={`purchase-panel-actions ${buyingStyles.purchaseActions}`}>
                  {consultationOnly ? (
                    <span className="button primary wide disabled" aria-disabled="true">
                      Estoque sob consulta
                    </span>
                  ) : packageOrderable && packagePieces && packagePriceCents ? (
                    <div className={buyingStyles.mobilePurchaseBar}>
                      <div className={buyingStyles.mobilePackagePrice}>
                        <strong>{money(packagePriceCents)}</strong>
                        <small>por embalagem</small>
                      </div>
                      <AddToCartButton
                        analyticsItem={{
                          name: product.name,
                          brand: product.brand.name,
                          category: product.category.label,
                          priceCents: displayPrice
                        }}
                        slug={product.slug}
                        quantity={packagePieces}
                        expectedPriceCents={packagePriceCents}
                        quantityLimit={quantity}
                        label={`Adicionar 1 embalagem (${packagePieces} ${isKitDisplay(product.slug, packagePieces) ? "kits" : "un."})`}
                        wide
                      />
                      <ProductCartProgressSlot />
                    </div>
                  ) : (
                    <span className="button primary wide disabled" aria-disabled="true">
                      {packagePieces && packagePriceCents ? "Sem embalagem completa" : "Embalagem sob consulta"}
                    </span>
                  )}
                  <WhatsAppLink href={whatsappHref} className="button whatsapp" inquiry={{
                    name: product.name, code: shoppingItem.code,
                    pack: !shoppingItem.consultation && packagePieces && packagePriceCents
                      ? cartContentsLabel(product.slug, packagePieces, packagePieces) + " · " + money(packagePriceCents) : undefined
                  }}>
                    {siteConfig.whatsapp.productCta}
                  </WhatsAppLink>
                  <small>{siteConfig.productConversion.bundlePrompt}</small>
                </div>
              </>
            )}
            <div className="purchase-metrics" aria-label="Resumo de compra">
              <div>
                <span>{siteConfig.productConversion.minimumLabel}</span>
                <strong>{money(siteConfig.wholesale.minimumOrderCents)}</strong>
                <small>{pendingMinimum ? "Confirme a condição de compra deste produto pelo WhatsApp." : boxes?.lotText || singleFive
                  ? "Você pode combinar produtos diferentes no pedido. Cada lote contém uma única referência."
                  : siteConfig.productConversion.minimumNote}</small>
              </div>
              <div>
                <span>{siteConfig.productConversion.freightLabel}</span>
                <strong>{siteConfig.productConversion.freightText}</strong>
              </div>
            </div>
            {boxes?.storeLot ? (
              <p>Venda por lote. Não é possível combinar referências no mesmo lote.</p>
            ) : boxes ? (
              <p>Venda por caixa completa. Não é possível combinar referências dentro de uma caixa.</p>
            ) : storeLot ? (
              <div className="fixed-package-note">
                <strong>Lote de venda da RosaGiro</strong>
                <span>{salesLotNote} O valor por unidade é apenas uma referência.</span>
              </div>
            ) : pendingMinimum ? (
              <div className="fixed-package-note">
                <strong>Venda sob consulta</strong>
                <span>Confirme a disponibilidade e a quantidade mínima antes de comprar.</span>
              </div>
            ) : held ? (
              <div className="fixed-package-note">
                <strong>Embalagem fechada</strong>
                <span>Não é possível escolher cores nem comprar unidades avulsas.</span>
              </div>
            ) : (
              <>
                <p>{packagePieces && packagePriceCents
                  ? "Venda por embalagem fechada. O preço por unidade é uma referência; cores e variações seguem a composição original da embalagem."
                  : siteConfig.productConversion.detailPanelNote}</p>
                <div className="fixed-package-note">
                  <strong>{purchaseNotice.title}</strong>
                  <span>{purchaseNotice.description}</span>
                </div>
              </>
            )}
          </div>
          <ShoppingTools {...shoppingItem} detail placement="body"
            references={boxes?.available.map(({ key, sku, label }) => ({ key, code: sku.code, label, sku: sku.id }))} />
          {editorialDescription ? (
            <section className={buyingStyles.editorialDescription} aria-labelledby="product-description-title">
              <h2 id="product-description-title">Sobre o produto</h2>
              <p>{editorialDescription}</p>
            </section>
          ) : null}
          <div className="badge-row">{product.badges.map((badge) => <span key={badge}>{customerDisplayText(badge)}</span>)}</div>
          <StoreTrustSignals signals={trustSignals} compact />
        </div>
      </section>

      <section className="section wholesale-info-panel product-wholesale-detail" aria-labelledby="wholesale-info-title">
        <div className="section-heading compact">
          <p className="eyebrow">{siteConfig.productConversion.wholesaleInfoEyebrow}</p>
          <h2 id="wholesale-info-title">{siteConfig.productConversion.wholesaleInfoTitle}</h2>
          <p>{siteConfig.productConversion.wholesaleInfoNote}</p>
        </div>
        <div className="wholesale-info-grid">
          {wholesaleLines.map((line) => (
            <div className={line.fallback ? "is-fallback" : ""} key={line.key}>
              <span>{line.label}</span>
              <strong>{line.value}</strong>
            </div>
          ))}
        </div>
      </section>

      <section className="section product-service-standard">
        <div className="section-heading">
          <p className="eyebrow">Suporte de compra</p>
          <h2>{siteConfig.productConversion.deliveryTitle}</h2>
          <p>{siteConfig.productConversion.deliveryBody}</p>
        </div>
        <div className="product-service-grid">
          {serviceCards.map((card) => (
            <div className={`product-service-card ${card.tone}`} key={card.label}>
              <span>{card.label}</span>
              <strong>{card.value}</strong>
            </div>
          ))}
        </div>
      </section>

      <Suspense
        fallback={
          <section className="section product-recommendations-loading" aria-busy="true">
            <div className="section-heading">
              <p className="eyebrow">Completar pedido</p>
              <h2>Carregando sugestões...</h2>
            </div>
          </section>
        }
      >
        <ProductRecommendations
          categorySlug={product.category.slug}
          productName={product.name}
          productSlug={product.slug}
          whatsappPhone={storeProfile.whatsapp}
        />
      </Suspense>
    </StoreShell>
  );
}
