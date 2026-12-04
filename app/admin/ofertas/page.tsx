import type { Prisma } from "@/src/generated/prisma/client";
import Image from "next/image";
import Link from "next/link";
import { AdminPromotionForm } from "@/components/AdminPromotionForm";
import { AdminShell } from "@/components/AdminShell";
import { createAdminTranslator } from "@/lib/admin-i18n";
import { getAdminLocale } from "@/lib/admin-i18n-server";
import { adminPromotionIneligibleReason, adminPromotionListHref } from "@/lib/admin-promotion";
import { requireAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { money } from "@/lib/money";
import {
  productPromotionPricing,
  productWholesalePackagePieces,
  productWholesaleRegularPackagePriceCents
} from "@/lib/product-wholesale";
import { saveAdminPromotion } from "./actions";
import styles from "./offers.module.css";

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const pageSize = 16;

function single(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function AdminOffersPage({ searchParams }: PageProps) {
  const [admin, params, locale] = await Promise.all([requireAdmin("/admin/ofertas"), searchParams, getAdminLocale()]);
  const t = createAdminTranslator(locale);
  const query = single(params.q)?.trim().slice(0, 120) || "";
  const selected = single(params.filter) === "selected";
  const requestedPage = Number(single(params.page));
  const where: Prisma.ProductWhereInput = {
    deletedAt: null,
    ...(selected ? { promotionEnabled: true } : {}),
    ...(query ? {
      OR: [
        { name: { contains: query, mode: "insensitive" } },
        { brand: { name: { contains: query, mode: "insensitive" } } },
        { mpn: { contains: query, mode: "insensitive" } },
        { skus: { some: { code: { contains: query, mode: "insensitive" } } } }
      ]
    } : {})
  };
  const totalProducts = await prisma.product.count({ where });
  const totalPages = Math.max(1, Math.ceil(totalProducts / pageSize));
  const page = Number.isSafeInteger(requestedPage) ? Math.min(Math.max(1, requestedPage), totalPages) : 1;
  const products = await prisma.product.findMany({
    where,
    orderBy: [{ name: "asc" }, { id: "asc" }],
    skip: (page - 1) * pageSize,
    take: pageSize,
    select: {
      id: true,
      name: true,
      brand: { select: { name: true } },
      image: true,
      mpn: true,
      active: true,
      deletedAt: true,
      priceCents: true,
      descriptionPt: true,
      stockStatus: true,
      baseBoxPieces: true,
      baseBoxPriceCents: true,
      wholesalePackage: true,
      promotionEnabled: true,
      promotionPackagePriceCents: true,
      updatedAt: true
    }
  });
  const pagination = { query, selected, page };

  return (
    <AdminShell adminName={admin.name}>
      <header className={`admin-heading ${styles.heading}`}>
        <h1>{t("Ofertas", "特价促销")}</h1>
        <p>{t("Escolha os produtos e defina o preço promocional da embalagem fechada.", "选择参与促销的商品并设置整包装特价。")}</p>
      </header>

      {single(params.saved) === "paused" ? (
        <div className="admin-notice success" role="status">
          {t("Oferta pausada. O último preço promocional ficou salvo.", "促销已暂停，上次的特价已保留。")}
        </div>
      ) : null}

      <form className={styles.filters} action="/admin/ofertas">
        <label className={styles.control}>
          {t("Buscar produto", "搜索商品")}
          <input name="q" type="search" defaultValue={query} maxLength={120} placeholder={t("Nome, marca ou SKU", "商品名、品牌或 SKU")} />
        </label>
        <label className={styles.control}>
          {t("Filtrar produtos", "筛选商品")}
          <select name="filter" defaultValue={selected ? "selected" : "all"}>
            <option value="all">{t("Todos", "全部")}</option>
            <option value="selected">{t("Selecionados para oferta", "已选促销")}</option>
          </select>
        </label>
        <button className="button primary" type="submit">{t("Aplicar", "应用")}</button>
      </form>

      {products.length ? (
        <section className={styles.list} aria-label={t("Produtos e ofertas", "商品与促销")}>
          {products.map((product) => {
            const pieces = productWholesalePackagePieces(product);
            const originalPrice = productWholesaleRegularPackagePriceCents(product);
            const ineligible = adminPromotionIneligibleReason(product);
            const activeOffer = !ineligible && Boolean(productPromotionPricing(product));

            return (
              <article className={styles.product} key={product.id}>
                <div className={styles.productInfo}>
                  {product.image ? (
                    <Image className={styles.image} src={product.image} alt="" width={72} height={72} unoptimized />
                  ) : null}
                  <div className={styles.details}>
                    <h2>{product.name}</h2>
                    <p>{product.brand.name}{product.mpn ? ` · ${product.mpn}` : ""}</p>
                    <p className={styles.originalPrice}>
                      {originalPrice && pieces
                        ? t(`Preço normal ${money(originalPrice)} por embalagem · ${pieces} un.`, `常规包价 ${money(originalPrice)} · 每包 ${pieces} 件`)
                        : t("Preço ou quantidade da embalagem sob consulta", "包价或包装件数待确认")}
                    </p>
                    {product.promotionEnabled ? (
                      <span className={activeOffer ? styles.activeStatus : styles.inactiveStatus}>
                        {activeOffer ? t("Oferta ativa", "特价生效中") : t("Selecionado, sem oferta ativa", "已选中，特价未生效")}
                      </span>
                    ) : null}
                  </div>
                </div>
                <AdminPromotionForm
                  action={saveAdminPromotion.bind(null, product.id, selected ? { query, page } : null)}
                  updatedAt={product.updatedAt.toISOString()}
                  promotionEnabled={product.promotionEnabled}
                  promotionPackagePriceCents={product.promotionPackagePriceCents}
                  regularPackagePriceCents={originalPrice}
                  packagePieces={pieces}
                  ineligible={ineligible}
                />
              </article>
            );
          })}
        </section>
      ) : (
        <div className="empty-state">
          <strong>{t("Nenhum produto encontrado", "未找到商品")}</strong>
          {query || selected ? <Link className="button secondary" href="/admin/ofertas">{t("Limpar filtros", "清除筛选")}</Link> : null}
        </div>
      )}

      {totalPages > 1 ? (
        <nav className={styles.pagination} aria-label={t("Paginação de produtos", "商品分页")}>
          {page > 1 ? <Link href={adminPromotionListHref({ ...pagination, page: page - 1 })} prefetch={false}>{t("Anterior", "上一页")}</Link> : null}
          <form className={styles.pageJump} action="/admin/ofertas">
            {query ? <input type="hidden" name="q" value={query} /> : null}
            {selected ? <input type="hidden" name="filter" value="selected" /> : null}
            <label className={styles.control}>
              {t(`Página · ${totalProducts} produtos`, `页码 · ${totalProducts} 件商品`)}
              <select name="page" key={page} defaultValue={page}>
                {Array.from({ length: totalPages }, (_, index) => (
                  <option value={index + 1} key={index + 1}>{t(`${index + 1} de ${totalPages}`, `第 ${index + 1} 页 / 共 ${totalPages} 页`)}</option>
                ))}
              </select>
            </label>
            <button className="button secondary" type="submit">{t("Ir", "跳转")}</button>
          </form>
          {page < totalPages ? <Link href={adminPromotionListHref({ ...pagination, page: page + 1 })} prefetch={false}>{t("Próxima", "下一页")}</Link> : null}
        </nav>
      ) : null}
    </AdminShell>
  );
}
