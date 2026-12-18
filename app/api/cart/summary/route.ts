import { isSingleFiveLot } from "@/lib/store-sales-lot";
import { storefrontPhoto } from "@/lib/consultation-photos";
import { productDisplayName, publicBrandName } from "@/lib/display-text";
import { requiresCatalogConfirmation } from "@/lib/catalog-review";
import { INVENTORY_MANAGEMENT_ENABLED } from "@/lib/inventory-policy";
import { boxParent, choiceUnit, hasReferenceBoxes, resolveBox } from "@/lib/catalog-boxes";
import { NextResponse } from "next/server";
import { getCartCompletionRecommendations } from "@/lib/cart-completion";
import type { CartSummary } from "@/lib/cart-summary";
import { prisma } from "@/lib/db";
import { discountCents, totalCents } from "@/lib/money";
import {
  productWholesalePackagePieces,
  productWholesalePackagePriceCents,
  productWholesaleOrderQuantityLimit,
  productWholesaleStockQuantity
} from "@/lib/product-wholesale";
import { siteConfig } from "@/lib/site-config";
import { isProductStockConsultationRequired } from "@/lib/source-catalog-product";
import {
  MAX_WHOLESALE_ORDER_TOTAL_CENTS,
  normalizeWholesaleLineQuantity,
  wholesaleOrderTotalLimitNotice,
  wholesaleReferenceUnitPriceCents
} from "@/lib/wholesale-order";
import type { Prisma } from "@/src/generated/prisma/client";

type CartSummaryItem = {
  slug?: unknown;
  quantity?: unknown;
};

const cartProductSelect = {
  id: true,
  mpn: true,
  compareAtPriceCents: true,
  slug: true,
  name: true,
  priceCents: true,
  baseBoxPriceCents: true,
  baseBoxPieces: true,
  promotionEnabled: true,
  promotionPackagePriceCents: true,
  wholesalePackage: true,
  descriptionPt: true,
  image: true,
  stockStatus: true,
  active: true,
  brand: { select: { name: true } },
  category: { select: { slug: true } },
  inventory: { select: { quantity: true } },
  skus: {
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, code: true, name: true, image: true, priceCents: true, quantity: true, active: true }
  }
} satisfies Prisma.ProductSelect;

const recommendationProductSelect = {
  ...cartProductSelect,
  badges: true,
  reviewCount: true
} satisfies Prisma.ProductSelect;

function parseItems(input: unknown) {
  if (!Array.isArray(input)) return [];

  const bySlug = new Map<string, { slug: string; quantity: number }>();
  for (const item of input as CartSummaryItem[]) {
    const slug = String(item?.slug || "").trim();
    const quantity = normalizeWholesaleLineQuantity(item?.quantity);
    if (!slug || quantity <= 0) continue;
    const existing = bySlug.get(slug);
    if (existing) existing.quantity = normalizeWholesaleLineQuantity(existing.quantity + quantity);
    else bySlug.set(slug, { slug, quantity });
  }

  return Array.from(bySlug.values());
}

export async function POST(request: Request) {
  try {
    const payload = await request.json();
    const requestedItems = parseItems(payload?.items);
    const uniqueSlugs = [...new Set(requestedItems.map((item) => boxParent(item.slug)))];
    const productsPromise = uniqueSlugs.length
      ? prisma.product.findMany({
          where: { slug: { in: uniqueSlugs }, deletedAt: null },
          select: cartProductSelect
        })
      : Promise.resolve([]);
    const recommendationProductsPromise = requestedItems.length && payload?.summaryOnly !== true
      ? prisma.product.findMany({
          where: {
            active: true,
            deletedAt: null,
            OR: INVENTORY_MANAGEMENT_ENABLED
              ? [{ inventory: { quantity: { gt: 0 } } }, { skus: { some: { active: true, quantity: { gt: 0 } } } }]
              : undefined
          },
          select: recommendationProductSelect,
          orderBy: { featuredRank: "asc" },
          take: 64
        })
      : Promise.resolve([]);
    const [products, recommendationProducts] = await Promise.all([productsPromise, recommendationProductsPromise]);
    const productMap = new Map(products.map((product) => [product.slug, product]));
    const lines = requestedItems.map<CartSummary["lines"][number]>((item) => {
      const parent = productMap.get(boxParent(item.slug));
      const resolved = resolveBox(item.slug, parent);
      // A known reference on a held family can still be identified for an inquiry.
      // Never recover a price, a purchasable SKU, or an unknown fragment this way.
      const inquiry = !resolved && parent && item.slug !== parent.slug && requiresCatalogConfirmation(parent)
        ? parent : undefined;
      const product = resolved?.product ?? inquiry;
      const name = product ? productDisplayName(product.name, product.brand.name) : item.slug;
      const stockQuantity = product ? productWholesaleStockQuantity(product) : 0;
      const quantityLimit = product ? productWholesaleOrderQuantityLimit(product) : 0;
      const held = product && (requiresCatalogConfirmation(product) ||
        (!resolved?.sku && hasReferenceBoxes(product.slug)));
      const packagePieces = product && !held ? productWholesalePackagePieces(product) : null;
      const packagePriceCents = product && !held ? productWholesalePackagePriceCents(product) : null;
      const packageValid = Boolean(packagePieces && item.quantity % packagePieces === 0);
      const packageCount = packagePieces && packageValid ? item.quantity / packagePieces : 0;
      const active = Boolean(product?.active);
      const available = Boolean(active && packagePieces && packagePriceCents &&
        quantityLimit >= packagePieces && quantityLimit >= item.quantity);
      const acceptedQuantity = product ? item.quantity : 0;
      const priceCents = product && packagePieces && packagePriceCents
        ? wholesaleReferenceUnitPriceCents(packagePriceCents, packagePieces)
        : held ? 0 : product?.priceCents || 0;
      const lineTotalCents = available && packagePriceCents ? packageCount * packagePriceCents : 0;
      const unit = product && choiceUnit(product.slug);
      const reselect = held && unit && product && !requiresCatalogConfirmation(product);
      const warning = !product
        ? "Produto não encontrado."
        : !active
          ? "Produto indisponível."
          : reselect
            ? "Este item está sem referência. Retire esta linha do carrinho e adicione a opção desejada na página do produto."
          : held && hasReferenceBoxes(product.slug) && requiresCatalogConfirmation(product)
            ? "Confirme a referência, a quantidade e o preço pelo WhatsApp."
          : held && hasReferenceBoxes(product.slug)
            ? "Escolha uma referência disponível na página do produto."
          : isProductStockConsultationRequired(product)
            ? "Estoque, embalagem e preço sob consulta com o atendimento."
            : !packagePieces || !packagePriceCents
              ? "Embalagem ou preço sob consulta. Fale com o atendimento."
              : quantityLimit < packagePieces
                ? "Sem embalagens completas em estoque."
                : item.quantity > quantityLimit
                  ? "Não há embalagens completas suficientes para esta quantidade."
                  : !packageValid
                    ? unit === "lote"
                      ? `Escolha lotes completos de ${packagePieces} unidades da mesma referência.`
                      : `Este produto é vendido somente em embalagem fechada com ${packagePieces} unidades.`
                    : "";

      return {
        slug: item.slug,
        productCode: resolved?.sku?.code || parent?.mpn || (parent?.skus.filter(sku => sku.active).length === 1
          ? parent.skus.find(sku => sku.active)?.code : undefined),
        ...(resolved?.sku && unit ? { chosenReference: resolved.sku.code, referenceUnit: unit }
          : available && isSingleFiveLot(item.slug, packagePieces, packagePriceCents) ? { referenceUnit: "lote" as const } : {}),
        ...(reselect && product ? { referencePath: "/produto/" + product.slug + "#referencias" } : {}),
        name: inquiry ? name + " · " + item.slug.slice(inquiry.slug.length + 5).toUpperCase() : name,
        brandName: publicBrandName(product?.brand.name || ""),
        image: product?.image ? storefrontPhoto(product, product.image) : "",
        priceCents,
        requestedQuantity: item.quantity,
        quantity: acceptedQuantity,
        stockQuantity: held ? null : stockQuantity,
        ...(held && active ? { catalogConfirmationRequired: true } : {}),
        quantityLimit,
        packagePieces,
        packagePriceCents,
        packageValid,
        packageCount,
        active,
        available,
        warning,
        lineTotalCents
      };
    });
    const validLines = lines.filter((line) => line.quantity > 0 && line.available && line.packageValid);
    const subtotal = validLines.reduce((sum, line) => sum + line.lineTotalCents, 0);
    const orderLimitNotice = subtotal > MAX_WHOLESALE_ORDER_TOTAL_CENTS ? wholesaleOrderTotalLimitNotice : undefined;
    const packageReady = !orderLimitNotice && lines.length > 0 && validLines.length === lines.length;
    const discount = discountCents();
    const total = totalCents(subtotal, discount, 0);
    const minimumOrderCents = siteConfig.wholesale.minimumOrderCents;
    const remainingToMinimumCents = Math.max(0, minimumOrderCents - subtotal);
    const preferredCategorySlugs = products.map((product) => product.category.slug).filter(Boolean);
    const recommendations = getCartCompletionRecommendations(recommendationProducts, requestedItems, {
      limit: 12,
      minimumOrderCents,
      cartSubtotalCents: subtotal,
      preferredCategorySlugs
    });

    const response: CartSummary = {
      lines,
      subtotalCents: subtotal,
      discountCents: discount,
      totalCents: total,
      minimumOrderCents,
      remainingToMinimumCents,
      minimumReached: remainingToMinimumCents === 0,
      packageReady,
      orderLimitNotice,
      recommendations
    };

    return NextResponse.json(response);
  } catch (error) {
    console.error(error);
    return NextResponse.json(
      {
        lines: [],
        subtotalCents: 0,
        discountCents: 0,
        totalCents: 0,
        minimumOrderCents: siteConfig.wholesale.minimumOrderCents,
        remainingToMinimumCents: siteConfig.wholesale.minimumOrderCents,
        minimumReached: false,
        packageReady: false,
        recommendations: [],
        error: "Não foi possível resumir o carrinho agora."
      },
      { status: 500 }
    );
  }
}
