"use server";

import { revalidatePath, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { adminPromotionListHref, validateAdminPromotion, type PromotionSaveState } from "@/lib/admin-promotion";
import { requireAdmin } from "@/lib/auth";
import { STOREFRONT_CATALOG_CACHE_TAG } from "@/lib/cache-tags";
import { prisma } from "@/lib/db";

type SelectedPromotionList = {
  query: string;
  page: number;
};

export async function saveAdminPromotion(
  productId: string,
  selectedList: SelectedPromotionList | null,
  previousState: PromotionSaveState | null,
  formData: FormData
): Promise<PromotionSaveState> {
  await requireAdmin("/admin/ofertas");

  const rawVersion = formData.get("updatedAt");
  const version = new Date(typeof rawVersion === "string" ? rawVersion : NaN);
  if (!Number.isFinite(version.valueOf()) || version.toISOString() !== rawVersion) {
    return { status: "stale", updatedAt: previousState?.updatedAt };
  }
  const enabled = formData.get("promotionEnabled") === "on";

  let result;
  try {
    result = await prisma.$transaction(async (tx) => {
      const product = await tx.product.findUnique({ where: { id: productId } });
      if (!product || product.deletedAt) return { status: "unavailable" } as const;
      if (product.updatedAt.valueOf() !== version.valueOf()) return { status: "stale" } as const;

      const validation = validateAdminPromotion(product, enabled, formData.get("promotionPackagePrice"));
      if (validation.error) return { status: validation.error } as const;

      const updated = await tx.product.updateMany({
        where: { id: productId, updatedAt: version, deletedAt: null },
        data: validation.data
      });
      if (updated.count !== 1) return { status: "stale" } as const;

      const { updatedAt } = await tx.product.findUniqueOrThrow({
        where: { id: productId },
        select: { updatedAt: true }
      });
      return {
        status: "saved",
        slug: product.slug,
        updatedAt: updatedAt.toISOString(),
        promotionPackagePriceCents: validation.data.promotionPackagePriceCents
      } as const;
    });
  } catch (error) {
    console.error("Failed to save product promotion", error);
    return { status: "failed", updatedAt: previousState?.updatedAt };
  }

  if (result.status !== "saved") return { status: result.status, updatedAt: previousState?.updatedAt };

  updateTag(STOREFRONT_CATALOG_CACHE_TAG);
  for (const path of ["/", "/promocoes", "/marcas", `/produto/${result.slug}`, "/carrinho", "/checkout", "/admin/ofertas", "/admin/produtos"]) {
    revalidatePath(path);
  }
  for (const path of ["/categoria/[slug]", "/marcas/[slug]", "/produto/[slug]"]) {
    revalidatePath(path, "page");
  }

  if (!enabled && selectedList) redirect(adminPromotionListHref({ ...selectedList, selected: true }, true));
  return {
    status: enabled ? "saved" : "paused",
    updatedAt: result.updatedAt,
    promotionPackagePriceCents: result.promotionPackagePriceCents
  };
}
