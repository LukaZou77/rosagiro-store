import { AddToCartButton } from "./AddToCartButton";
import { OptimizedProductImage } from "./OptimizedProductImage";
import { WhatsAppLink } from "./WhatsAppLink";
import type { CatalogProduct } from "@/lib/catalog";
import type { ReferenceBoxes } from "@/lib/catalog-boxes";
import { money } from "@/lib/money";
import { siteUrl } from "@/lib/site-config";
import { buildWhatsAppBaseHref } from "@/lib/whatsapp";
import { wholesaleReferenceUnitPriceCents } from "@/lib/wholesale-order";
import styles from "./ReferenceBoxes.module.css";

type Props = {
  product: CatalogProduct;
  boxes: ReferenceBoxes;
  phone?: string | null;
  limit: number;
};

export function referenceInquiry(product: Pick<CatalogProduct, "slug" | "name">, phone?: string | null, code?: string) {
  const message = [
      "Olá! Estou vendo " + product.name + " na RosaGiro.",
      code ? "Podem confirmar o preço e a quantidade por caixa da referência " + code + "?" :
        "Podem me ajudar com as referências e a compra por caixa?",
      siteUrl("/produto/" + product.slug)
  ].join("\n");
  return buildWhatsAppBaseHref(phone) + "?text=" + encodeURIComponent(message);
}

export function ReferenceBoxPicker({ product, boxes, phone, limit }: Props) {
  const query = (code?: string) => referenceInquiry(product, phone, code);
  return (
    <section id="referencias" className={styles.picker} aria-label="Caixas por referência">
      <p>Escolha a referência. As opções disponíveis para compra vêm em caixas com {boxes.packing}.</p>
      {[...boxes.available, ...boxes.options.filter(o => !o.total)].map(option => {
        const { sku, label, total, key, id } = option;
        return (
          <div id={id} key={id} data-reference={sku.code} className={styles.option}>
            {total && (
              <a href={option.image} className={styles.preview} target="_blank" rel="noopener noreferrer"
                aria-label={"Ampliar foto de " + sku.code}>
                <OptimizedProductImage src={option.image} alt={sku.code} width={64} height={76} sizes="64px" />
              </a>
            )}
            <div className={styles.details}>
              <b>{sku.code}</b>
              <small>{label}</small>
              {total ? <strong>{money(total)} <small>/ caixa</small></strong> : <small>Sob consulta</small>}
            </div>
            {total ? (
              <AddToCartButton slug={key} reference={{ slug: product.slug, skuId: sku.id, code: sku.code }}
                quantity={12} quantityLimit={limit} label="Adicionar caixa"
                analyticsItem={{ name: product.name + " · " + sku.code, brand: product.brand.name,
                  category: product.category.label, priceCents: wholesaleReferenceUnitPriceCents(total, 12) }} />
            ) : (
              <WhatsAppLink className={styles.inquiry} href={query(sku.code)} ariaLabel={"Consultar " + sku.code + " no WhatsApp"}>
                Consultar no WhatsApp
              </WhatsAppLink>
            )}
          </div>
        );
      })}
      <WhatsAppLink className={styles.ask} href={query()}>Tirar dúvida no WhatsApp</WhatsAppLink>
    </section>
  );
}
