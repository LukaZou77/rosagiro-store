import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { crc32, deflateSync } from "node:zlib";
import sharp from "sharp";
import { optimizeProductPng } from "./product-image-png";
import { normalizeProductGallery } from "./product-import-shared";

const uploads: Array<{ pathname: string; body: File | Buffer; options: Record<string, unknown> }> = [];
const deletions: string[][] = [];
let failAt = -1;
const blobBase = "https://test.public.blob.vercel-storage.com/";
mock.module("@vercel/blob", {
  namedExports: {
    put: async (pathname: string, body: File | Buffer, options: Record<string, unknown>) => {
      if (uploads.length === failAt) throw new Error("Storage interrupted");
      uploads.push({ pathname, body, options });
      return { url: blobBase + pathname };
    },
    del: async (paths: string[]) => { deletions.push(paths); }
  }
});

const previousStorage = process.env.PRODUCT_IMAGE_STORAGE;
process.env.PRODUCT_IMAGE_STORAGE = "vercel_blob";
const { saveProductImageUploads } = await import("./product-images");
if (previousStorage === undefined) delete process.env.PRODUCT_IMAGE_STORAGE;
else process.env.PRODUCT_IMAGE_STORAGE = previousStorage;

const previousToken = process.env.BLOB_READ_WRITE_TOKEN;
beforeEach(() => {
  uploads.length = deletions.length = 0;
  failAt = -1;
  process.env.BLOB_READ_WRITE_TOKEN = "test-only-no-network";
});
afterEach(() => {
  if (previousToken === undefined) delete process.env.BLOB_READ_WRITE_TOKEN;
  else process.env.BLOB_READ_WRITE_TOKEN = previousToken;
});

function file(bytes: Uint8Array, name = "original.png", type = "image/png") {
  return new File([Uint8Array.from(bytes)], name, { type, lastModified: 100 });
}

test("distinct bytes retain unique non-overwriting paths, exact fallback files and one-year caching", async () => {
  const files = [file(Uint8Array.of(0, 255, 1, 128, 42)), file(Uint8Array.of(0, 255, 1, 128, 43))];
  const urls = await saveProductImageUploads("Test Product", files);
  assert.equal(uploads.length, 2);
  assert.equal(new Set(urls).size, 2);
  for (const [index, upload] of uploads.entries()) {
    assert.match(upload.pathname, /^products\/test-product\/\d+-[a-f0-9]{12}\.png$/);
    assert.equal(upload.body, files[index]);
    assert.deepEqual(upload.options, {
      access: "public", contentType: "image/png", allowOverwrite: false, cacheControlMaxAge: 31536000
    });
  }
});

test("exact repeats reuse only this batch's writes without shifting primary indices", async () => {
  const first = file(Uint8Array.of(1, 2));
  const second = file(Uint8Array.of(2, 1));
  const copy = file(Uint8Array.of(1, 2), "other.png");
  const urls = await saveProductImageUploads("one", [first, copy, second, first, second]);
  assert.equal(uploads.length, 2);
  assert.deepEqual(urls, [urls[0], urls[0], urls[2], urls[0], urls[2]]);
  assert.deepEqual(normalizeProductGallery("", urls), [urls[0], urls[2]]);
  const [later] = await saveProductImageUploads("one", [first]);
  const [other] = await saveProductImageUploads("two", [copy]);
  assert.equal(new Set([...urls, later, other]).size, 4);
  assert.equal(deletions.length, 0);
});

test("an interrupted batch cleans up its own new object once, leaving earlier saves untouched", async () => {
  const first = file(Uint8Array.of(1));
  await saveProductImageUploads("one", [first]);
  failAt = 2;
  await assert.rejects(saveProductImageUploads("one", [first, first, file(Uint8Array.of(2))]), /interrupted/);
  assert.deepEqual(deletions, [[blobBase + uploads[1].pathname]]);
});

function fixture() {
  return sharp({ create: { width: 320, height: 160, channels: 4, background: { r: 170, g: 17, b: 44, alpha: 0 } } })
    .withMetadata({ orientation: 6 });
}

test("PNG shrinks without changing raw pixels, transparency, EXIF orientation, ICC or dimensions", async () => {
  const source = await fixture().png({ compressionLevel: 0 }).toBuffer();
  await saveProductImageUploads("one", [file(source), file(source, "copy.png")]);
  assert.equal(uploads.length, 1);
  assert.equal(uploads[0].options.contentType, "image/png");
  const result = uploads[0].body;
  assert.ok(Buffer.isBuffer(result) && result.length < source.length);
  const originalMeta = await sharp(source).metadata();
  assert.ok(originalMeta.exif && originalMeta.icc && originalMeta.hasAlpha && originalMeta.orientation === 6);
  assert.deepEqual(await sharp(result).metadata(), { ...originalMeta, size: result.length });
  assert.deepEqual(await sharp(result).raw().toBuffer(), await sharp(source).raw().toBuffer());
  assert.equal(await optimizeProductPng(result), result);
});

test("JPEG and WebP remain byte-for-byte unchanged", async () => {
  const files = [
    file(await fixture().jpeg().toBuffer(), "image.jpg", "image/jpeg"),
    file(await fixture().webp().toBuffer(), "image.webp", "image/webp")
  ];
  await saveProductImageUploads("one", files);
  assert.equal(uploads[0].body, files[0]);
  assert.equal(uploads[1].body, files[1]);
});

function chunk(type: string, bytes: Buffer) {
  const data = Buffer.concat([Buffer.from(type), bytes]);
  const size = Buffer.alloc(4);
  const checksum = Buffer.alloc(4);
  size.writeUInt32BE(bytes.length);
  checksum.writeUInt32BE(crc32(data));
  return Buffer.concat([size, data, checksum]);
}

test("unsupported frames, oversized pixels, malformed data or excess inflation keep the original", async () => {
  const png = await fixture().png({ compressionLevel: 0 }).toBuffer();
  const header = Buffer.from(png.subarray(16, 29));
  const tooLarge = Buffer.from(header);
  tooLarge.writeUInt32BE(4096, 0);
  tooLarge.writeUInt32BE(4096, 4);
  const tiny = Buffer.from(header);
  tiny.writeUInt32BE(1, 0);
  tiny.writeUInt32BE(1, 4);
  const corrupt = Buffer.from(png);
  corrupt[corrupt.length - 14] ^= 1;
  const split = png.subarray(0, 33);
  const rest = png.subarray(33);
  const stream = deflateSync(Buffer.alloc(160 * (1 + 320 * 4)), { level: 0 });
  for (const original of [
    corrupt, png.subarray(0, -1),
    Buffer.concat([split, chunk("acTL", Buffer.from("0000000200000000", "hex")), rest]),
    Buffer.concat([png.subarray(0, 8), chunk("IHDR", tooLarge), rest]),
    Buffer.concat([png.subarray(0, 8), chunk("IHDR", tiny), rest]),
    Buffer.concat([split, chunk("IDAT", Buffer.concat([stream, stream])), png.subarray(-12)]),
    await fixture().png({ progressive: true, compressionLevel: 0 }).toBuffer()
  ]) assert.equal(await optimizeProductPng(original), original);
});
