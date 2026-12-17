import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import test from "node:test";
import photos from "./consultation-photos.json";
import { storefrontGallery, storefrontPhoto } from "./consultation-photos";
import { requiresCatalogConfirmation } from "./catalog-review";
import { GET } from "../app/catalog/consulta/[asset]/route";

test("reviewed artwork is bound to the exact held listing and immutable image revision", () => {
  assert.equal(new Set(photos.flatMap(r => r.slugs)).size, 468);
  assert.equal(new Set(photos.map(r => r.src)).size, 356);
  assert.equal(photos.filter(r => !r.key).length, 2);
  for (const row of photos) {
    assert.ok(row.slugs.length);
    for (const slug of row.slugs) {
      assert.ok(requiresCatalogConfirmation({ slug }));
      assert.equal(storefrontPhoto({ slug: "some-other-product" }, row.src), row.src);
      assert.equal(storefrontPhoto({ slug, promotionEnabled: true }, row.src), row.src);
      assert.equal(storefrontPhoto({ slug, promotionPackagePriceCents: 7000 }, row.src), row.src);
      assert.equal(storefrontPhoto({ slug }, row.src + "?v=new"), row.src + "?v=new");
      const other = "/new-primary.jpg";
      if (!row.key) {
        assert.deepEqual(storefrontGallery({ slug }, [other, row.src]), [other]);
        assert.deepEqual(storefrontGallery({ slug }, [row.src, other]), [row.src, other]);
        assert.deepEqual(storefrontGallery({ slug, promotionEnabled: true }, [other, row.src]), [other, row.src]);
        continue;
      }
      const id = createHash("sha256").update("rg1:" + row.sha + JSON.stringify(row.boxes)).digest("hex").slice(0, 24);
      const path = "/catalog/consulta/" + row.key;
      assert.ok(row.key.endsWith(id + ".webp"));
      assert.equal(row.key.startsWith("board-"), row.src.includes("/boards/") || row.src.startsWith("/catalog/rg-"));
      assert.ok(row.boxes.length);
      assert.equal(storefrontPhoto({ slug }, row.src), path);
      assert.deepEqual(storefrontGallery({ slug }, [row.src, other]), [path, other]);
    }
  }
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
