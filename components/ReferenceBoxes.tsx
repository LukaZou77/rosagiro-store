import { AddToCartButton } from "./AddToCartButton";
import { OptimizedProductImage } from "./OptimizedProductImage";
import { WhatsAppLink } from "./WhatsAppLink";
import type { CatalogProduct } from "@/lib/catalog";
import { choiceUnit, type ReferenceBoxes } from "@/lib/catalog-boxes";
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

export function referenceInquiry(product: Pick<CatalogProduct, "slug" | "name">, phone?: string | null, code?: string, storeLot = false) {
  const message = [
      "Olá! Estou vendo " + product.name + " na RosaGiro.",
      storeLot ? (code ? "Podem confirmar a disponibilidade e o preço do lote da referência " + code + "?" :
        choiceUnit(product.slug) ? "Podem me ajudar a escolher o lote por referência?" : "Podem me ajudar a escolher os lenços por referência?") :
      code ? "Podem confirmar o preço e a quantidade por caixa da referência " + code + "?" :
        "Podem me ajudar com as referências e a compra por caixa?",
      siteUrl("/produto/" + product.slug)
  ].join("\n");
  return buildWhatsAppBaseHref(phone) + "?text=" + encodeURIComponent(message);
}

export function ReferenceBoxPicker({ product, boxes, phone, limit }: Props) {
  const query = (code?: string) => referenceInquiry(product, phone, code, boxes.storeLot);
  return (
    <section id="referencias" className={styles.picker} data-priced={choiceUnit(product.slug) || undefined} aria-label={boxes.storeLot ? "Lotes por referência" : "Caixas por referência"}>
      {boxes.storeLot
        ? <p>Escolha a referência. Cada lote da RosaGiro contém {boxes.packing}.</p>
        : <p>Escolha a referência. As opções disponíveis para compra vêm em caixas com {boxes.packing}.</p>}
      {[...boxes.available, ...boxes.options.filter(o => !o.total)].map(option => {
        const { sku, label, total, key, id } = option;
        return (
          <div id={id} key={id} data-reference={sku.code} className={styles.option}>
            {total && (
              <a href={option.image} className={styles.preview} target="_blank" rel="noopener noreferrer"
                aria-label={"Ampliar foto de " + (boxes.sameOption ? label : sku.code)}>
                <OptimizedProductImage src={option.image} alt={boxes.sameOption ? label : sku.code} width={64} height={76} sizes="64px" />
              </a>
            )}
            <div className={styles.details}>
              <b>{boxes.sameOption ? label : sku.code}</b>
              <small>{boxes.sameOption ? sku.code : label}</small>
              {total ? <strong>{money(total)} <small>/ {boxes.storeLot ? "lote" : "caixa"}</small></strong> : <small>Sob consulta</small>}
            </div>
            {total ? (
              <AddToCartButton expectedPriceCents={total} slug={key} reference={{ slug: product.slug, skuId: sku.id, code: sku.code }}
                quantity={boxes.units} quantityLimit={limit} label={boxes.storeLot ? "Adicionar lote" : "Adicionar caixa"}
                analyticsItem={{ name: product.name + " · " + sku.code, brand: product.brand.name,
                  category: product.category.label, priceCents: wholesaleReferenceUnitPriceCents(total, boxes.units) }} />
            ) : (
              <WhatsAppLink inquiry={{ name: product.name, code: sku.code }} className={styles.inquiry} href={query(sku.code)} ariaLabel={"Consultar " + sku.code + " no WhatsApp"}>
                Consultar no WhatsApp
              </WhatsAppLink>
            )}
          </div>
        );
      })}
      <WhatsAppLink inquiry={{ name: product.name }} className={styles.ask} href={query()}>Tirar dúvida no WhatsApp</WhatsAppLink>
    </section>
  );
}
