import assert from "node:assert/strict";
import { mock, test } from "node:test";

const uploads: Array<{ pathname: string; body: File; options: Record<string, unknown> }> = [];
mock.module("@vercel/blob", {
  namedExports: {
    put: async (pathname: string, body: File, options: Record<string, unknown>) => {
      uploads.push({ pathname, body, options });
      return { url: `https://test.public.blob.vercel-storage.com/${pathname}` };
    },
    del: async () => { throw new Error("Unexpected delete"); }
  }
});

const previousStorage = process.env.PRODUCT_IMAGE_STORAGE;
process.env.PRODUCT_IMAGE_STORAGE = "vercel_blob";
const { saveProductImageUploads } = await import("./product-images");
if (previousStorage === undefined) delete process.env.PRODUCT_IMAGE_STORAGE;
else process.env.PRODUCT_IMAGE_STORAGE = previousStorage;

test("new Blob uploads retain exact files with unique paths and non-overwriting one-year caching", async () => {
  const previousToken = process.env.BLOB_READ_WRITE_TOKEN;
  process.env.BLOB_READ_WRITE_TOKEN = "test-only-no-network";
  try {
    const bytes = new Uint8Array([0, 255, 1, 128, 42]);
    const file = new File([bytes], "original.png", { type: "image/png" });
    const urls = await saveProductImageUploads("Test Product", [file, file]);
    assert.equal(uploads.length, 2);
    assert.equal(new Set(urls).size, 2);
    for (const upload of uploads) {
      assert.match(upload.pathname, /^products\/test-product\/\d+-[a-f0-9]{12}\.png$/);
      assert.equal(upload.body, file);
      assert.deepEqual(new Uint8Array(await upload.body.arrayBuffer()), bytes);
      assert.deepEqual(upload.options, {
        access: "public", contentType: "image/png", allowOverwrite: false, cacheControlMaxAge: 31536000
      });
    }
  } finally {
    if (previousToken === undefined) delete process.env.BLOB_READ_WRITE_TOKEN;
    else process.env.BLOB_READ_WRITE_TOKEN = previousToken;
  }
});
