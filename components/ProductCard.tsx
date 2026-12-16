import { requiresCatalogConfirmation } from "@/lib/catalog-review";
import { IntentLink } from "@/components/IntentLink";
import { AddToCartButton } from "@/components/AddToCartButton";
import { OptimizedProductImage } from "@/components/OptimizedProductImage";
import { shouldDisplayProductBrand } from "@/components/ProductBrandDisplay";
import buyingStyles from "@/components/ProductBuying.module.css";
import { WhatsAppLink } from "@/components/WhatsAppLink";
import type { CatalogCardProduct } from "@/lib/catalog";
import { customerDisplayText } from "@/lib/display-text";
import { money } from "@/lib/money";
import {
  productCardPricing,
  productWholesalePackageLabel,
  productPromotionPricing
} from "@/lib/product-wholesale";
import {
  productOrderQuantityLimit,
  productShortStockLabel,
  productStockTone
} from "@/lib/product-conversion";
import { siteConfig } from "@/lib/site-config";
import { isProductStockConsultationRequired, isSourceCatalogConsultationProduct, sourceCatalogPriceLabel } from "@/lib/source-catalog-product";
import { buildProductWhatsAppHref } from "@/lib/whatsapp";

function normalizedLabel(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

function isSpecialCardBadge(badge: string) {
  const normalized = normalizedLabel(badge);
  if (!normalized || /^(atacado|em estoque|sem estoque|批发|有存货|缺货)/i.test(normalized)) return false;
  return /^(destaque|novo|mais vendido|favorito|lancamento|lançamento|top)$/i.test(normalized);
}

function productCardTags(product: CatalogCardProduct) {
  const tags = [product.category.label, product.subcategory].map(customerDisplayText).filter(Boolean);
  const seen = new Set<string>();

  return tags.filter((tag) => {
    const key = normalizedLabel(tag);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 2);
}

export function ProductCard({ product, whatsappPhone }: { product: CatalogCardProduct; whatsappPhone?: string | null }) {
  const quantity = productOrderQuantityLimit(product);
  const held = requiresCatalogConfirmation(product);
  const consultationOnly = isProductStockConsultationRequired(product);
  const heroBadge = product.badges.map(customerDisplayText).find(isSpecialCardBadge) || "";
  const stockTone = productStockTone(product);
  const shortStockLabel = productShortStockLabel(product);
  const whatsappHref = buildProductWhatsAppHref(product, whatsappPhone);
  const infoTags = productCardTags(product);
  const matchedCodes = product.matchedCodes;
  const codeTag = matchedCodes?.length ? (
    <span className={buyingStyles.cardSearchCodes}>
      {matchedCodes.length === 1 ? "Código" : "Códigos"} {matchedCodes.join(", ")}
    </span>
  ) : null;
  const { package: displayedPackage, displayPriceCents: displayPrice } = productCardPricing(product);
  const packagePieces = displayedPackage?.pieces;
  const promotion = held ? null : productPromotionPricing(product);
  const available = Boolean(packagePieces && quantity >= packagePieces);
  const packageOrderable = available;
  const showBrand = shouldDisplayProductBrand(product.brand.name);
  const priceLabel = isSourceCatalogConsultationProduct(product)
    ? sourceCatalogPriceLabel(product.wholesalePackage)
    : siteConfig.productConversion.priceLabel;

  return (
    <article className={consultationOnly ? "product-card is-consultation" : available ? "product-card" : "product-card is-unavailable"}>
      <IntentLink
        href={`/produto/${product.slug}`}
        className={product.image ? "product-image" : "product-image has-no-photo"}
        aria-label={product.image ? undefined : [product.name, product.volume].filter(Boolean).join(", ")}
      >
        {promotion || heroBadge ? <span className="product-badge">{promotion ? "Oferta" : heroBadge}</span> : null}
        {product.image ? (
          <OptimizedProductImage
            src={product.image}
            alt={product.name}
            fill
            sizes="(min-width: 1180px) 23vw, (min-width: 760px) 31vw, 50vw"
          />
        ) : (
          <span className="product-image-unavailable">Imagem indisponível</span>
        )}
      </IntentLink>
      <div className="product-card-body">
        <div className="product-meta-line">
          {showBrand ? <span>{product.brand.name}</span> : null}
          <small className={`stock-chip ${stockTone}`}>{shortStockLabel}</small>
        </div>
        <IntentLink href={`/produto/${product.slug}`} className="product-card-title" title={product.name}>
          <h3 className={held ? buyingStyles.consultTitle : undefined}>{product.name}</h3>
        </IntentLink>
        {/* The card grid has one tag row. A second wrapper creates an implicit column. */}
        {product.matchedShade || codeTag || infoTags.length ? (
          <div
            className="product-card-tags"
            aria-label={product.matchedShade ? "Cor, área de uso e tipo do produto" :
              infoTags.length ? (codeTag ? "Código, área de uso e tipo do produto" : "Área de uso e tipo do produto") : undefined}
          >
            {product.matchedShade ? <span>{product.matchedShade}</span> : null}
            {codeTag}
            {infoTags.map((tag) => (
              <span key={tag}>{tag}</span>
            ))}
          </div>
        ) : null}
        {held ? (
          <div className="product-card-bottom">
            <div className={buyingStyles.cardPrice}>
              <strong>Preço e embalagem</strong>
              <small>Consulte nossa equipe antes de fazer o pedido.</small>
            </div>
            <WhatsAppLink href={whatsappHref} className={`button whatsapp ${buyingStyles.consultCard}`} ariaLabel={`Consultar estoque de ${product.name} no WhatsApp`}>
              Consultar no WhatsApp
            </WhatsAppLink>
          </div>
        ) : (
          <div className="product-card-bottom">
            <div className={buyingStyles.cardPrice}>
              <div className={buyingStyles.cardUnitPrice}>
                <strong>{money(displayPrice)}</strong>
                <span>{displayedPackage ? "/ un. (aprox.)" : priceLabel}</span>
              </div>
              {promotion ? <small>De <del>{money(promotion.regularPackagePriceCents)}</del> / embalagem</small> : null}
              <small>
                {displayedPackage
                  ? `${displayedPackage.pieces} ${displayedPackage.pieces === 1 ? "unidade" : "unidades"} · ${money(displayedPackage.priceCents)} por embalagem`
                  : productWholesalePackageLabel(product)}
              </small>
            </div>
            <div className="product-card-actions">
              {consultationOnly ? (
                <button type="button" disabled>
                  Estoque sob consulta
                </button>
              ) : !packagePieces ? (
                <IntentLink className="button secondary" href={`/produto/${product.slug}`}>
                  Consultar embalagem
                </IntentLink>
              ) : !packageOrderable ? (
                <button type="button" disabled>
                  Sem embalagem completa
                </button>
              ) : (
                <AddToCartButton
                  analyticsItem={{
                    name: product.name,
                    brand: product.brand.name,
                    category: product.category.label,
                    priceCents: displayPrice
                  }}
                  slug={product.slug}
                  quantity={packagePieces}
                  quantityLimit={quantity}
                  label="Adicionar 1 embalagem"
                  disabled={!available}
                />
              )}
              <WhatsAppLink href={whatsappHref} className="whatsapp-inline" ariaLabel={`Consultar ${product.name} no WhatsApp`}>
                {siteConfig.whatsapp.productSecondaryCta}
              </WhatsAppLink>
            </div>
          </div>
        )}
      </div>
    </article>
  );
}
