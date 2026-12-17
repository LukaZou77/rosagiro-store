import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import * as productImages from "./product-images";
import { emptyPriceAdjustment } from "./product-price-adjustment";

const moduleUrl = (path: string) => new URL(path, import.meta.url).href;
const slug = "produto-teste";
const otherSlug = "outro-produto-teste";
const oldImage = `/uploads/products/${slug}/anterior.png`;
const newImage = `/uploads/products/${slug}/nova.png`;
type ProductImages = { image: string; gallery: string[]; trayImage: string | null };
let authenticated = true;
let duplicateSlug = false;
let uploadFailed = false;
let transactionOutcome: "saved" | "rejected" | "commit-response-lost" = "saved";

function newCalls() {
  return {
    reads: [] as string[], uploads: [] as string[], deletions: [] as string[][],
    writes: [] as string[], revalidated: [] as string[], transactions: 0,
    savedProductImages: {} as Record<string, ProductImages>,
    savedSkuImages: [] as Array<string | null>
  };
}
let calls = newCalls();

function recordProductImages(id: string, { image, gallery, trayImage }: ProductImages) {
  calls.savedProductImages[id] = { image, gallery, trayImage };
}

const tx = {
  product: {
    update: async ({ where, data }: { where: { id: string }; data: ProductImages }) => {
      calls.writes.push("update product");
      recordProductImages(where.id, data);
    },
    create: async ({ data }: { data: ProductImages }) => {
      calls.writes.push("create product");
      recordProductImages("created-product", data);
      return { id: "created-product", slug };
    }
  },
  productSku: {
    aggregate: async () => ({ _sum: { quantity: null }, _count: { _all: 0 } }),
    updateMany: async ({ data }: { data: { image: string | null } }) => {
      calls.writes.push("update sku");
      calls.savedSkuImages.push(data.image);
    }
  },
  inventory: {
    upsert: async () => { calls.writes.push("upsert inventory"); },
    create: async () => { calls.writes.push("create inventory"); }
  }
};

mock.module(moduleUrl("./auth.ts"), { exports: {
  getAdmin: async () => authenticated ? { id: "admin-test" } : null,
  clearAdminSession: () => undefined, hashPassword: () => undefined, rememberAdminEmail: () => undefined,
  requireAdmin: () => undefined, setAdminSession: () => undefined, verifyPassword: () => undefined
} });
mock.module(moduleUrl("./db.ts"), { exports: { prisma: {
  product: {
    findUnique: async ({ where }: { where: { slug?: string; id?: string } }) => {
      calls.reads.push(where.slug ? "slug" : "product");
      if (where.slug) return duplicateSlug ? { id: "existing-product", deletedAt: null } : null;
      return { slug: where.id === "product-2" ? otherSlug : slug, image: oldImage, gallery: [oldImage] };
    },
    findMany: async () => [{ id: "product-1", slug, image: oldImage, gallery: [oldImage] }],
    deleteMany: async ({ where }: { where: { id: { in: string[] }; deletedAt: { not: null } } }) => {
      assert.deepEqual(where, { id: { in: ["product-1"] }, deletedAt: { not: null } });
      calls.writes.push("delete product");
      return { count: 1 };
    }
  },
  brand: { findUnique: async () => { calls.reads.push("brand"); return { id: "brand-1" }; } },
  category: { findUnique: async () => { calls.reads.push("category"); return { id: "category-1" }; } },
  productSubcategory: { findUnique: async () => {
    calls.reads.push("subcategory");
    return { id: "subcategory-1", categoryId: "category-1", label: "Categoria" };
  } },
  $transaction: async (operation: (database: typeof tx) => Promise<unknown>) => {
    calls.transactions++;
    if (transactionOutcome === "rejected") throw new Error("Failed transaction");
    const result = await operation(tx);
    if (transactionOutcome === "commit-response-lost") throw new Error("Lost commit response");
    return result;
  }
} } });
mock.module(moduleUrl("./product-price-adjustment-server.ts"), { exports: {
  createPriceAdjustmentJob: () => undefined,
  getSavedPriceAdjustmentConfig: async () => emptyPriceAdjustment
} });
mock.module(moduleUrl("./product-images.ts"), { exports: {
  ...productImages,
  saveProductImageUploads: async (productSlug: string, files: File[]) => {
    if (!files.length) return [];
    assert.equal(productSlug, slug);
    calls.uploads.push(...files.map((file) => file.name));
    if (uploadFailed) throw new Error("Falha no envio das imagens.");
    return files.map(() => newImage);
  },
  deleteProductImages: async (_productSlug: string, images: string[]) => {
    calls.deletions.push(images);
  }
} });
mock.module("next/cache", { exports: {
  revalidatePath: (path: string) => calls.revalidated.push(path),
  updateTag: () => undefined,
  unstable_cache: (fn: unknown) => fn
} });
mock.module("next/navigation", { exports: { redirect: (path: string) => { throw new Error(`REDIRECT:${path}`); } } });

const { createProductAction, permanentlyDeleteProductsAction, updateProductDetailAction } = await import("../app/admin/actions");

beforeEach(() => {
  authenticated = true;
  duplicateSlug = false;
  uploadFailed = false;
  transactionOutcome = "saved";
  calls = newCalls();
});

function productForm() {
  const form = new FormData();
  form.set("productId", "product-1");
  form.set("name", "Produto Teste");
  form.set("descriptionPt", "Descrição do produto.");
  form.set("price", "12,34");
  form.set("brandId", "brand-1");
  form.set("categoryId", "category-1");
  form.set("subcategoryId", "subcategory-1");
  form.set("quantity", "100");
  form.set("returnTo", "/admin/produtos?q=Rosa&page=3");
  form.set("galleryExisting", oldImage);
  form.set("removeGalleryImage", oldImage);
  form.set("galleryFiles", new File([new Uint8Array([1, 2, 3])], "nova.png", { type: "image/png" }));
  return form;
}

test("both product actions require an admin before reading products, uploading, or writing", async () => {
  authenticated = false;
  for (const action of [createProductAction, updateProductDetailAction]) {
    const result = await action(productForm());
    assert.equal("loginRequired" in result && result.loginRequired, true);
    assert.match(result.error, /sessão expirou/);
  }
  assert.deepEqual(calls, newCalls());
});

test("duplicate slug returns an editable error with no upload or create", async () => {
  duplicateSlug = true;
  assert.deepEqual(await createProductAction(productForm()), { error: "Este slug já existe. Use outro identificador para o produto." });
  assert.deepEqual(calls, { ...newCalls(), reads: ["slug"] });
});

test("a saved update detaches the old gallery image and redirects with its filters", async () => {
  await assert.rejects(updateProductDetailAction(productForm()), (error: Error) => {
    assert.match(error.message, /^REDIRECT:/);
    const redirect = new URL(error.message.slice("REDIRECT:".length), "https://admin.invalid");
    assert.equal(redirect.pathname, `/admin/produtos/${slug}`);
    assert.equal(redirect.searchParams.get("saved"), "1");
    assert.equal(redirect.searchParams.get("returnTo"), "/admin/produtos?q=Rosa&page=3");
    return true;
  });
  assert.equal(calls.transactions, 1);
  assert.deepEqual(calls.writes, ["update product", "upsert inventory"]);
  assert.deepEqual(calls.uploads, ["nova.png"]);
  assert.deepEqual(calls.savedProductImages["product-1"], { image: newImage, gallery: [newImage], trayImage: null });
  assert.deepEqual(calls.deletions, []);
  assert.ok(calls.revalidated.includes(`/produto/${slug}`));
});

test("removing a gallery image preserves use of the same image in the tray and a SKU", async () => {
  const form = productForm();
  form.set("trayImage", oldImage);
  form.set("skuRowKey", "variation");
  form.set("skuId:variation", "sku-1");
  form.set("skuName:variation", "Variação");
  form.set("skuCode:variation", "VAR-1");
  form.set("skuImage:variation", oldImage);

  await assert.rejects(updateProductDetailAction(form), /^Error: REDIRECT:/);

  assert.deepEqual(calls.savedProductImages["product-1"], { image: newImage, gallery: [newImage], trayImage: oldImage });
  assert.deepEqual(calls.savedSkuImages, [oldImage]);
  assert.deepEqual(calls.deletions, []);
});

test("a concurrent save can retain the gallery image on another product", async () => {
  const otherForm = productForm();
  otherForm.set("productId", "product-2");
  otherForm.delete("removeGalleryImage");
  otherForm.delete("galleryFiles");

  await Promise.all([
    assert.rejects(updateProductDetailAction(productForm()), /^Error: REDIRECT:/),
    assert.rejects(updateProductDetailAction(otherForm), /^Error: REDIRECT:/)
  ]);

  assert.deepEqual(calls.savedProductImages["product-1"].gallery, [newImage]);
  assert.deepEqual(calls.savedProductImages["product-2"].gallery, [oldImage]);
  assert.deepEqual(calls.deletions, []);
});

test("permanent deletion removes the product record and leaves its image files in storage", async () => {
  const form = new FormData();
  form.set("productIds", "product-1");

  await assert.rejects(permanentlyDeleteProductsAction(form), /^Error: REDIRECT:\/admin\/produtos\/lixeira\?deleted=1$/);

  assert.deepEqual(calls.writes, ["delete product"]);
  assert.deepEqual(calls.deletions, []);
  assert.ok(calls.revalidated.includes(`/produto/${slug}`));
});

test("a failed upload returns an editable error before starting the transaction", async () => {
  uploadFailed = true;

  assert.deepEqual(await updateProductDetailAction(productForm()), { error: "Falha no envio das imagens." });

  assert.deepEqual(calls.uploads, ["nova.png"]);
  assert.equal(calls.transactions, 0);
  assert.deepEqual(calls.deletions, []);
});

test("rejected transactions keep both forms editable and retain uploads for offline cleanup", async () => {
  transactionOutcome = "rejected";
  assert.match((await createProductAction(productForm())).error, /Não foi possível criar o produto/);
  assert.match((await updateProductDetailAction(productForm())).error, /Não foi possível salvar o produto/);
  assert.equal(calls.transactions, 2);
  assert.deepEqual(calls.uploads, ["nova.png", "nova.png"]);
  assert.deepEqual(calls.deletions, []);
  assert.deepEqual(calls.writes, []);
  assert.deepEqual(calls.revalidated, []);
});

test("when the commit response is lost, both forms keep every image written to the database", async () => {
  transactionOutcome = "commit-response-lost";

  assert.match((await createProductAction(productForm())).error, /Não foi possível criar o produto/);
  assert.match((await updateProductDetailAction(productForm())).error, /Não foi possível salvar o produto/);

  assert.deepEqual(calls.writes, ["create product", "create inventory", "update product", "upsert inventory"]);
  assert.deepEqual(calls.savedProductImages["created-product"].gallery, [newImage]);
  assert.deepEqual(calls.savedProductImages["product-1"].gallery, [newImage]);
  assert.deepEqual(calls.deletions, []);
});
