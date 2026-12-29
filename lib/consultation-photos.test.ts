import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import test from "node:test";
import consultationListings from "./consultation-status-photos.json";
import photos from "./consultation-photos.json";
import { storefrontGallery, storefrontPhoto } from "./consultation-photos";
import { requiresCatalogConfirmation } from "./catalog-review";
import { GET } from "../app/catalog/consulta/[asset]/route";

test("reviewed artwork is bound to the exact reviewed listing and immutable image revision", () => {
  assert.equal(new Set(photos.flatMap(r => r.slugs)).size, 626);
  assert.equal(new Set(photos.map(r => r.src)).size, 508);
  assert.equal(new Set(consultationListings).size, 28);
  assert.equal(requiresCatalogConfirmation({ slug: "unrelated", stockStatus: "Sob consulta" }), false);
  assert.equal(photos.filter(r => !r.key).length, 0);
  const released = new Set<string>();
  for (const row of photos) {
    assert.ok(row.slugs.length);
    for (const slug of row.slugs) {
      const byStatus = consultationListings.includes(slug);
      const listing = byStatus ? { slug, stockStatus: "Sob consulta" } : { slug };
      if (!requiresCatalogConfirmation(listing)) released.add(slug);
      else assert.equal(requiresCatalogConfirmation({ slug }), !byStatus);
      if (byStatus) {
        assert.equal(requiresCatalogConfirmation({ slug, stockStatus: "Em estoque" }), false);
        assert.equal(requiresCatalogConfirmation({ ...listing, promotionEnabled: true }), false);
        assert.equal(requiresCatalogConfirmation({ ...listing, promotionPackagePriceCents: 7000 }), false);
        assert.equal(storefrontPhoto({ slug }, row.src), row.src);
        assert.equal(storefrontPhoto({ slug, stockStatus: "Em estoque" }, row.src), row.src);
      }
      assert.equal(storefrontPhoto({ slug: "some-other-product" }, row.src), row.src);
      assert.equal(storefrontPhoto({ ...listing, promotionEnabled: true }, row.src), row.src);
      assert.equal(storefrontPhoto({ ...listing, promotionPackagePriceCents: 7000 }, row.src), row.src);
      assert.equal(storefrontPhoto(listing, row.src + "?v=new"), row.src + "?v=new");
      const other = "/new-primary.jpg";
      const id = createHash("sha256").update("rg1:" + row.sha + JSON.stringify(row.boxes)).digest("hex").slice(0, 24);
      const path = "/catalog/consulta/" + row.key;
      assert.ok(row.key.endsWith(id + ".webp"));
      assert.equal(row.key.startsWith("board-"), row.src.includes("/boards/") || row.src.startsWith("/catalog/rg-"));
      assert.ok(row.boxes.length);
      assert.equal(storefrontPhoto(listing, row.src), path);
      assert.deepEqual(storefrontGallery(listing, [row.src, other]), [path, other]);
    }
  }
  assert.equal(released.size, 92);
});

test("the storefront cannot be used to render an arbitrary URL or serve a changed supplier board", async () => {
  const request = new Request("https://rosagiro.com.br/catalog/consulta/unknown.webp");
  const original = globalThis.fetch;
  try {
    let calls = 0;
    globalThis.fetch = async () => { calls++; return new Response("replacement"); };
    const get = (asset: string) => GET(request, { params: Promise.resolve({ asset }) });
    assert.equal((await get("https://invalid.example/path")).status, 404);
    assert.equal(calls, 0);
    const row = photos.find(p => p.key && p.src.startsWith("https://"))!;
    const response = await get(row.key);
    assert.equal(calls, 1);
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(await response.text(), "");
  } finally {
    globalThis.fetch = original;
  }
});

test("only the incorrect HB-704 photos are suppressed on the disputed product", () => {
  const product = { slug: "mascara-facial-de-tecido-ruby-skin-ruby-rose-hb-704" };
  const photos = ["https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/mascara-facial-de-tecido-ruby-skin-ruby-rose-hb-704/sku-01-hb_704.jpg", "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/mascara-facial-de-tecido-ruby-skin-ruby-rose-hb-704/sku-02-hb_704.jpg", "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/mascara-facial-de-tecido-ruby-skin-ruby-rose-hb-704/package-hb_704.jpg"];
  assert.equal(storefrontPhoto(product, photos[0]), "");
  assert.deepEqual(storefrontGallery(product, [...photos, "/correct.jpg"]), ["/correct.jpg"]);
  assert.deepEqual(storefrontGallery({ slug: "another" }, photos), photos);
  assert.deepEqual(storefrontGallery({ ...product, promotionEnabled: true }, photos), photos);
});

test("an unrelated second image is suppressed only for the exact held product", () => {
  for (const [slug, wrong] of [
    ["primer-facial-amor-anjo-202503-115b", "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/primer-facial-amor-anjo-202503-115b/package-202503_115b.jpg"],
    ["gloss-sos-bocao-colors-volume-labial-vivai-310011-06", "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/gloss-sos-bocao-colors-volume-labial-vivai-310011-06/package-clean-310011.jpg"],
    ["mascara-de-cilios-viv-222311", "https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/mascara-de-cilios-viv-222311/package-clean-222311.jpg"]
  ]) {
    const gallery = ["main.jpg", wrong, "updated.jpg"];
    assert.deepEqual(storefrontGallery({ slug }, gallery), ["main.jpg", "updated.jpg"]);
    assert.deepEqual(storefrontGallery({ slug: "other" }, gallery), gallery);
    assert.deepEqual(storefrontGallery({ slug, promotionEnabled: true }, gallery), gallery);
    assert.deepEqual(storefrontGallery({ slug, promotionPackagePriceCents: 7000 }, gallery), gallery);
  }
});
