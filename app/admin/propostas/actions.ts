"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { getProductPage, getSavedProducts, type CatalogCardProduct } from "@/lib/catalog";
import { prisma } from "@/lib/db";
import { productWholesaleOrderQuantityLimit, productWholesalePackagePieces, productWholesalePackagePriceCents } from "@/lib/product-wholesale";
import { isProposalToken, validateProposalLines, type ProposalLine } from "@/lib/proposal-core";
import type { FreightInput } from "@/lib/proposal-freight";
import { changeProposal, createProposal, saveManualFreight } from "@/lib/proposal-store";

const route = "/admin/propostas";

function modelCode(product: CatalogCardProduct) {
  const variants = product.skus.filter(sku => sku.active);
  return product.mpn?.trim() || (variants.length === 1 ? variants[0].code.trim() : "");
}

export async function searchProposalProducts(query: string, page = 1) {
  await requireAdmin(route);
  if (typeof query !== "string" || !query.trim() || query.length > 100 ||
      !Number.isSafeInteger(page) || page < 1 || page > 10000) return null;
  const results = await getProductPage({ query: query.trim(), page, pageSize: 8 });
  return {
    page: results.page, totalPages: results.totalPages, total: results.total,
    products: results.products.map(product => ({
      productSlug: product.slug,
      code: modelCode(product),
      name: product.name,
      brand: product.brand.name,
      image: product.image,
      available: productWholesaleOrderQuantityLimit(product) > 0,
      packagePieces: productWholesalePackagePieces(product),
      packagePriceCents: productWholesalePackagePriceCents(product)
    }))
  };
}

type Entry = Pick<ProposalLine, "code" | "name" | "brand" | "productSlug" | "quantity" | "packagePieces" | "packagePriceCents">;

export async function saveProposalPreview(entries: Entry[], days: number) {
  await requireAdmin(route);
  if (!Array.isArray(entries) || !entries.length || entries.length > 100 ||
      !Number.isSafeInteger(days) || days < 1 || days > 30) return { error: "invalid" } as const;

  const slugs: string[] = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== "object" ||
        typeof entry.code !== "string" || !entry.code.trim() || entry.code.length > 80 ||
        typeof entry.name !== "string" || !entry.name.trim() || entry.name.length > 200 ||
        typeof entry.brand !== "string" || !entry.brand.trim() || entry.brand.length > 100 ||
        !Number.isSafeInteger(entry.quantity) || !Number.isSafeInteger(entry.packagePieces) ||
        !Number.isSafeInteger(entry.packagePriceCents)) return { error: "invalid" } as const;
    if (entry.productSlug !== undefined) {
      if (typeof entry.productSlug !== "string" || !entry.productSlug.trim() || entry.productSlug.length > 250)
        return { error: "invalid" } as const;
      slugs.push(entry.productSlug);
    }
  }

  // Refresh storefront names and photos. Only the negotiated terms come from the form.
  const products = slugs.length ? await getSavedProducts(slugs) : [];
  if (products.length !== slugs.length) return { error: "catalog" } as const;
  const weights = slugs.length ? await prisma.product.findMany({
    where: { slug: { in: slugs }, active: true, deletedAt: null },
    select: { slug: true, weightGrams: true }
  }) : [];
  if (weights.length !== slugs.length) return { error: "catalog" } as const;
  const lines: ProposalLine[] = [];
  for (const { productSlug, code, name, brand, quantity, packagePieces, packagePriceCents } of entries) {
    const terms = { quantity, packagePieces, packagePriceCents };
    if (!productSlug) {
      lines.push({ ...terms, code: code.trim(), name: name.trim(), brand: brand.trim(), image: "" });
      continue;
    }

    const product = products.find(item => item.slug === productSlug);
    if (!product || productWholesaleOrderQuantityLimit(product) < quantity ||
        name !== product.name || brand !== product.brand.name ||
        (modelCode(product) && code !== modelCode(product))) return { error: "catalog" } as const;
    lines.push({
      ...terms, productSlug, code: modelCode(product) || code.trim(),
      name: product.name, brand: product.brand.name, image: product.image,
      volume: product.volume, subcategory: product.subcategory,
      weightGrams: weights.find(row => row.slug === productSlug)?.weightGrams ?? null
    });
  }

  let validated: ProposalLine[];
  try {
    validated = validateProposalLines(lines);
  } catch {
    return { error: "invalid" } as const;
  }
  const token = await createProposal(validated, false, days);
  revalidatePath(route);
  return { token } as const;
}

export async function updateProposalStatus(token: string, action: "enable" | "revoke", confirmed: boolean) {
  await requireAdmin(route);
  if (confirmed !== true || !isProposalToken(token) ||
      (action !== "enable" && action !== "revoke")) return false;
  const changed = await changeProposal(token, action);
  revalidatePath(route);
  return changed;
}

export async function saveProposalFreight(token: string, input: FreightInput | null, confirmed: boolean): Promise<boolean> {
  const admin = await requireAdmin(route);
  if (confirmed !== true) return false;
  const saved = await saveManualFreight(token, input, admin.id);
  if (saved) revalidatePath(route);
  return saved;
}
