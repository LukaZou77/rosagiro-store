import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { retiredProductSlugs } from "@/lib/catalog-redirects";
import { boxParent, hasReferenceBoxes, referenceBoxes, resolveBox } from "@/lib/catalog-boxes";
import { isProductStockConsultationRequired } from "@/lib/source-catalog-product";
import { storefrontPhoto } from "@/lib/consultation-photos";
import type { Prisma } from "@/src/generated/prisma/client";
import { productDisplayName, publicBrandName } from "@/lib/display-text";
import { productWholesalePackagePieces, productWholesalePackagePriceCents, productWholesaleOrderQuantityLimit } from "@/lib/product-wholesale";
import { orderAccessCookieName, sameOriginRequest, verifyOrderAccessGrant } from "@/lib/order-access-core";
import type { CatalogCodeMatches } from "@/lib/catalog-code-search";
import { validSlug, type Quote, type Purchase } from "@/lib/shopping-library";

function reply(data: object, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

const productSelect = {
  id: true, slug: true, name: true, mpn: true, active: true, priceCents: true, compareAtPriceCents: true,
  baseBoxPriceCents: true, baseBoxPieces: true, wholesalePackage: true, descriptionPt: true,
  promotionEnabled: true, promotionPackagePriceCents: true, image: true, stockStatus: true,
  inventory: { select: { quantity: true } }, brand: { select: { name: true } },
  skus: {
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, name: true, active: true, code: true, image: true, priceCents: true, quantity: true }
  }
} satisfies Prisma.ProductSelect;
type Parent = Prisma.ProductGetPayload<{ select: typeof productSelect }>;

function quote(slug: string, parent?: Parent): Quote {
  const resolved = resolveBox(slug, parent);
  if (!resolved) return {
    slug, id: "", sku: null, name: "", price: 0, pieces: 0, limit: 0, reason: "Produto indisponível."
  };
  const { product, sku } = resolved;
  const missingChoice = !sku && hasReferenceBoxes(product.slug);
  const held = missingChoice || isProductStockConsultationRequired(product);
  const pieces = !held && productWholesalePackagePieces(product) || 0;
  const price = !held && productWholesalePackagePriceCents(product) || 0;
  const limit = held ? 0 : productWholesaleOrderQuantityLimit(product);
  const reason = missingChoice ? "Escolha a referência na página do produto."
    : !price || !pieces ? "Sob consulta."
    : limit < pieces ? "Sem embalagem completa disponível." : "";
  return {
    slug, id: product.id, sku: sku?.id ?? null, name: productDisplayName(product.name, product.brand.name),
    photo: storefrontPhoto(product, product.image), brand: publicBrandName(product.brand.name),
    code: sku?.code || product.mpn || "", price, pieces, limit, reason, requiresReference: missingChoice
  };
}

async function currentProducts(slugs: string[]) {
  const products = await prisma.product.findMany({
    where: { slug: { in: [...new Set(slugs.map(boxParent))] }, active: true, deletedAt: null },
    select: productSelect
  });
  const parents = new Map(products.map(product => [product.slug, product]));
  return slugs.map(slug => quote(slug, parents.get(boxParent(slug))));
}

async function searchProducts(query: string, offset: number) {
  const pageSize = 12;
  const { getStoreMatches } = await import("@/lib/store-search-server");
  const matches: CatalogCodeMatches = query ? await getStoreMatches(query) : new Map();
  const codes = [...matches].filter(([, match]) => match.rank < 3).map(([id]) => id);
  // The regular catalog matcher treats numbers as exact codes. Also support
  // complete titles containing digits and reference codes containing a slash.
  const filter: Prisma.ProductWhereInput = !query ? {} : matches.size
    ? { id: { in: codes.length ? codes : [...matches.keys()] } }
    : { OR: [
      { name: { contains: query, mode: "insensitive" } },
      { skus: { some: { active: true, code: { equals: query, mode: "insensitive" } } } }
    ] };
  const rows = await prisma.product.findMany({
    where: { ...filter, active: true, deletedAt: null, slug: { notIn: retiredProductSlugs } }, select: productSelect,
    orderBy: [{ featuredRank: "asc" }, { slug: "asc" }], skip: offset, take: pageSize + 1
  });
  const products = rows.slice(0, pageSize).flatMap(parent => {
    const boxes = referenceBoxes(parent);
    if (!boxes) return [quote(parent.slug, parent)];
    const matched = matches.get(parent.id)?.codes ?? [query];
    const targetsSku = parent.skus.some(sku => matched.some(code => code.toLowerCase() === sku.code.toLowerCase()));
    const exact = boxes.available.filter(option => matched.some(code =>
      code.toLowerCase() === option.sku.code.toLowerCase()));
    // An unavailable exact SKU must never turn into a shelf of sibling options.
    const options = targetsSku || exact.length ? exact : boxes.available;
    return options.length ? options.map(option => quote(option.key, parent)) : [quote(parent.slug, parent)];
  });
  return { products, next: rows.length > pageSize ? offset + pageSize : null };
}

// Customer identification is self-reported. Use it only to narrow the scope:
// every order also requires its own unexpired HttpOnly access grant.
async function purchases(request: NextRequest, customerId: string, requestedOrder?: string, summaryOnly = false) {
  const secret = process.env.SESSION_SECRET?.trim();
  if (!secret || !request.cookies.getAll().some(cookie => cookie.name.startsWith("rg_order_access_"))) return [];
  const where = { customerId, status: { in: ["PAID", "FULFILLING", "SHIPPED"] as ("PAID" | "FULFILLING" | "SHIPPED")[] } };
  const candidates = await prisma.order.findMany({
    where: { ...where, ...(requestedOrder ? { orderNumber: requestedOrder } : {}) },
    orderBy: { createdAt: "desc" }, take: 100, select: { orderNumber: true }
  });
  const expiry = new Map<string, number>();
  for (const { orderNumber } of candidates) {
    if (!/^[a-z0-9-]{3,80}$/i.test(orderNumber)) continue;
    const grant = request.cookies.get(orderAccessCookieName(orderNumber, secret))?.value;
    if (grant && verifyOrderAccessGrant(orderNumber, grant, secret)) {
      // Use only the verified v1 expiry for clearing the UI. The grant stays HttpOnly.
      expiry.set(orderNumber, Number(grant.split(".")[1]));
    }
  }
  if (!expiry.size) return [];
  const results = await prisma.order.findMany({
    where: { ...where, orderNumber: { in: [...expiry.keys()] } }, orderBy: { createdAt: "desc" },
    select: { orderNumber: true, createdAt: true, subtotalCents: true, items: !summaryOnly && { select: {
      productSlug: true, productId: true, productSkuId: true, productName: true, productSkuCode: true,
      quantity: true, packagePieces: true, packagePriceCents: true, lineTotalCents: true
    } } }
  });
  const now = Date.now();
  return results.filter(order => (expiry.get(order.orderNumber) ?? 0) > now).map<Purchase>(order => ({
    key: order.orderNumber, name: "Pedido " + order.orderNumber,
    accessRemainingMs: expiry.get(order.orderNumber)! - now,
    date: order.createdAt.toISOString(), cents: order.subtotalCents,
    rows: (order.items ?? []).map(item => {
      const code = item.productSkuCode || "";
      const slug = item.productSlug + (code ? "#ref-" + code.toLowerCase() : "");
      const full = item.packagePieces && item.quantity % item.packagePieces === 0;
      const pieces = full ? item.packagePieces! : item.quantity;
      return {
        slug, name: item.productName, code, id: item.productId || "", sku: item.productSkuId,
        packs: full ? item.quantity / pieces : 1, pieces, price: full ? item.packagePriceCents || 0 : item.lineTotalCents
      };
    })
  }));
}

export async function POST(request: NextRequest) {
  // Next normalizes numeric loopback addresses to localhost in nextUrl. Keep
  // the browser's original authority, including the port, for origin checks.
  const authority = request.headers.get("host") || request.nextUrl.host;
  if (!sameOriginRequest(request.nextUrl.protocol + "//" + authority, request.headers.get("origin"))) return reply({}, 403);
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return reply({}, 415);
  let data;
  try {
    if (Number(request.headers.get("content-length")) > 100000) return reply({}, 413);
    const body = await request.text();
    if (body.length > 100000) return reply({}, 413);
    data = JSON.parse(body);
  } catch { return reply({}, 400); }

  try {
    if (data?.action === "search") {
      const { query, offset = 0 } = data;
      if (typeof query !== "string" || query.length > 120 || (query.trim() && !/[\p{L}\p{N}]/u.test(query)) ||
          !Number.isSafeInteger(offset) || offset < 0 || offset > 100000) return reply({}, 400);
      return reply(await searchProducts(query.trim(), offset));
    }
    if (data?.action === "orders" && typeof data.customerId === "string" && /^[a-z0-9_-]{1,128}$/i.test(data.customerId)) {
      if (data.orderNumber !== undefined && (typeof data.orderNumber !== "string" || !/^[a-z0-9-]{3,80}$/i.test(data.orderNumber))) {
        return reply({}, 400);
      }
      return reply({ orders: await purchases(request, data.customerId, data.orderNumber, data.summaryOnly === true) });
    }
    if (data?.action === "products" && Array.isArray(data.slugs) &&
      data.slugs.length > 0 && data.slugs.length <= 100 && data.slugs.every(validSlug)) {
      return reply({ products: await currentProducts([...new Set<string>(data.slugs)]) });
    }
    return reply({}, 400);
  } catch {
    return reply({ error: "Não foi possível consultar os dados agora." }, 503);
  }
}
