import { ShoppingTools, SavedCardCount } from "@/components/ShoppingLibrary";
import { MessageCircle } from "lucide-react";
import { referenceInquiry } from "./ReferenceBoxes";
import { boxParent, hasReferenceBoxes, referenceBoxes } from "@/lib/catalog-boxes";
import { cartContentsLabel, isKitDisplay } from "@/lib/store-sales-lot";
import { verifiedInquiryPrice, historicalPhotoNotice, requiresCatalogConfirmation } from "@/lib/catalog-review";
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

function productTitleReference(product: CatalogCardProduct) {
  const listed = product.mpn?.trim();
  if (listed) {
    const title = product.name.trimEnd().replace(/\)$/, "");
    const start = title.length - listed.length;
    return start > 0 && /[\s(]/.test(title[start - 1]) &&
      title.slice(start).toUpperCase() === listed.toUpperCase() ? listed : undefined;
  }

  // Earlier imports may store the model only in the title and its variant codes.
  const suffix = product.name.match(/\s\(?([A-Z0-9]+(?:[.-][A-Z0-9]+)*)\)?$/i)?.[1];
  if (!suffix || !/\d/.test(suffix) || !/[A-Z]/i.test(suffix)) return;
  const model = suffix.toUpperCase();
  if (product.skus.some(({ active, code }) =>
    active && (code.toUpperCase() === model || code.toUpperCase().startsWith(model + "-")))) {
    return suffix;
  }
}

export function ProductCard({ product, whatsappPhone, cardLayout, selection = false }: {
  product: CatalogCardProduct;
  selection?: boolean;
  whatsappPhone?: string | null;
  cardLayout?: "home" | "catalog";
}) {
  const boxes = referenceBoxes(product);
  const family = hasReferenceBoxes(product.slug);
  const code = product.matchedCodes?.length === 1 ? product.matchedCodes[0] : undefined;
  const ref = boxes?.options.find(o => o.sku.code === code);
  const exact = code && family && (boxParent(product.slug + "#ref-" + code.toLowerCase()) === product.slug ||
    product.skus.some(s => s.code === code));
  const selected = ref ? [ref] : exact ? [] : boxes?.available;
  const boxPrices = selected?.flatMap(o => o.total ? [o.total] : []) ?? [];
  const cardImage = family ? (ref && !ref.total ? null : selected?.[0]?.image) : product.image;
  const href = "/produto/" + product.slug + (ref ? "#" + ref.id : "");
  const startingPrice = Math.min(...boxPrices);
  const quantity = productOrderQuantityLimit(product);
  const inquiryPrice = verifiedInquiryPrice(product);
  const held = requiresCatalogConfirmation(product) || (family && !boxes);
  const consultationOnly = isProductStockConsultationRequired(product);
  const heroBadge = product.badges.map(customerDisplayText).find(isSpecialCardBadge) || "";
  const stockTone = productStockTone(product);
  const shortStockLabel = productShortStockLabel(product);
  const whatsappHref = family ? referenceInquiry(product, whatsappPhone, code, boxes?.storeLot) : buildProductWhatsAppHref(product, whatsappPhone);
  const infoTags = productCardTags(product);
  const matchedCodes = product.matchedCodes;
  const codeTag = matchedCodes?.length ? (
    <span className={buyingStyles.cardSearchCodes}>
      {matchedCodes.length === 1 ? "Código" : "Códigos"} {matchedCodes.join(", ")}
    </span>
  ) : null;
  const titleReference = !held && !family && !codeTag ? productTitleReference(product) : undefined;
  const { package: displayedPackage, displayPriceCents: displayPrice } = productCardPricing(product);
  const packagePieces = displayedPackage?.pieces;
  const promotion = held ? null : productPromotionPricing(product);
  const available = Boolean(packagePieces && quantity >= packagePieces);
  const packageOrderable = available;
  const needsConsultation = family ? !ref?.total : held || consultationOnly || !packagePieces;
  const referenceAvailable = Boolean(ref?.total && boxes && quantity >= boxes.units);
  const activeSkus = product.skus.filter((sku) => sku.active);
  const codeLabel = ref?.sku.code || code || (!family && activeSkus.length === 1 ? activeSkus[0].code : "");
  const inquiry = {
    name: product.name, code: codeLabel,
    pack: !needsConsultation && !family && displayedPackage
      ? cartContentsLabel(product.slug, displayedPackage.pieces, displayedPackage.pieces) + " · " + money(displayedPackage.priceCents) : undefined
  };
  const showBrand = shouldDisplayProductBrand(product.brand.name);
  const priceLabel = isSourceCatalogConsultationProduct(product)
    ? sourceCatalogPriceLabel(product.wholesalePackage)
    : siteConfig.productConversion.priceLabel;

  return (
    <article className={boxPrices.length ? "product-card" : consultationOnly || family ? "product-card is-consultation" : available ? "product-card" : "product-card is-unavailable"}>
      <IntentLink
        href={href}
        className={cardImage ? "product-image" : "product-image has-no-photo"}
        aria-label={cardImage ? undefined : [product.name, product.volume].filter(Boolean).join(", ")}
      >
        {promotion || heroBadge ? <span className="product-badge">{promotion ? "Oferta" : heroBadge}</span> : null}
        {cardImage ? (
          <OptimizedProductImage
            src={cardImage}
            alt={product.name}
            cardLayout={cardLayout}
            fill
            sizes="(min-width: 1180px) 23vw, (min-width: 760px) 31vw, 50vw"
          />
        ) : (
          <span className="product-image-unavailable">Imagem indisponível</span>
        )}
        {selection && !!packagePieces && !family && <SavedCardCount slug={product.slug} pieces={packagePieces} />}
      </IntentLink>
      <ShoppingTools
        selection={selection}
        slug={ref?.key ?? product.slug}
        code={codeLabel || ""}
        name={product.name}
        available={family ? referenceAvailable : !needsConsultation && available}
        consultation={needsConsultation}
        family={family && !ref}
      />
      <div className="product-card-body">
        <div className="product-meta-line">
          {showBrand ? <span>{product.brand.name}</span> : null}
          <small className={`stock-chip ${boxPrices.length ? "ready" : needsConsultation ? "consultation" : !available ? "out" : stockTone}`}>
            {boxPrices.length ? (boxes?.storeLot ? "Por lote" : "Por caixa") : needsConsultation ? "Sob consulta" :
              !available && stockTone === "ready" ? "Indisponível" : shortStockLabel}
          </small>
        </div>
        <IntentLink href={href} className="product-card-title" title={product.name}>
          <h3 className={held ? buyingStyles.consultTitle : undefined}>{product.name}</h3>
        </IntentLink>
        {/* The card grid has one tag row. A second wrapper creates an implicit column. */}
        {product.matchedShade || codeTag || titleReference || infoTags.length ? (
          <div
            className="product-card-tags"
            aria-label={product.matchedShade ? "Cor, área de uso e tipo do produto" :
              infoTags.length ? (codeTag ? "Código, área de uso e tipo do produto" : "Área de uso e tipo do produto") : undefined}
          >
            {product.matchedShade ? <span>{product.matchedShade}</span> : null}
            {codeTag}
            {titleReference ? (
              <span className={buyingStyles.cardTitleReference} data-product-reference={titleReference}>
                {titleReference}
              </span>
            ) : null}
            {infoTags.map((tag) => (
              <span key={tag}>{tag}</span>
            ))}
          </div>
        ) : null}
        {boxes && !boxPrices.length && !(exact && !ref) ? (
          <div className="product-card-bottom">
            <div className={buyingStyles.cardPrice}>
              <strong>Sob consulta</strong>
              <small>Confirme o preço e a embalagem.</small>
            </div>
            <IntentLink className={`button secondary ${buyingStyles.consultCard}`} href={ref ? href : href + "#referencias"}>
              Consultar referência
            </IntentLink>
          </div>
        ) : boxes && boxPrices.length ? (
          <div className="product-card-bottom">
            <div className={buyingStyles.cardPrice}>
              <div className={buyingStyles.cardUnitPrice}>
                <strong>{money(startingPrice)}</strong>
                <span>{Math.max(...boxPrices) !== startingPrice ? "a " + money(Math.max(...boxPrices)) : boxes.storeLot ? "por lote" : "por caixa"}</span>
              </div>
              <small>{boxes.packing} por {boxes.storeLot ? "lote" : "caixa"}</small>
            </div>
            <IntentLink className={`button primary ${buyingStyles.consultCard}`} href={ref ? href : href + "#referencias"}>
              {ref ? "Ver referência" : "Ver referências"}
            </IntentLink>
          </div>
        ) : held || family ? (
          <div className="product-card-bottom">
            <div className={buyingStyles.cardPrice}>
              <strong>{inquiryPrice ? money(inquiryPrice) + " por unidade" : "Preço e embalagem"}</strong>
              <small>{inquiryPrice ? "Mínimo de 10 caixas. Confirme a quantidade por caixa." :
                historicalPhotoNotice(product.slug) ?? "Consulte nossa equipe antes de fazer o pedido."}</small>
            </div>
            <WhatsAppLink inquiry={inquiry} href={whatsappHref} className={`button whatsapp ${buyingStyles.consultCard}`} ariaLabel={`Consultar estoque de ${product.name} no WhatsApp`}>
              Consultar no WhatsApp
            </WhatsAppLink>
          </div>
        ) : (
          <div className="product-card-bottom">
            <div className={buyingStyles.cardPrice}>
              <div className={buyingStyles.cardUnitPrice}>
                <strong>{money(displayPrice)}</strong>
                <span>{displayedPackage ? (isKitDisplay(product.slug, displayedPackage.pieces) ? "/ kit" : "/ un. (aprox.)") : priceLabel}</span>
              </div>
              {promotion ? <small>De <del>{money(promotion.regularPackagePriceCents)}</del> / embalagem</small> : null}
              <small>
                {displayedPackage
                  ? `${displayedPackage.pieces} ${isKitDisplay(product.slug, displayedPackage.pieces) ? "kits" : displayedPackage.pieces === 1 ? "unidade" : "unidades"} · ${money(displayedPackage.priceCents)} por embalagem`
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
                  expectedPriceCents={displayedPackage?.priceCents}
                  quantityLimit={quantity}
                  label="Adicionar 1 embalagem"
                  disabled={!available}
                />
              )}
              <WhatsAppLink inquiry={inquiry} href={whatsappHref} className="whatsapp-inline" ariaLabel={`Consultar ${product.name} no WhatsApp`}>
                <MessageCircle aria-hidden size={16} /> {siteConfig.whatsapp.productSecondaryCta}
              </WhatsAppLink>
            </div>
          </div>
        )}
      </div>
    </article>
  );
}
