import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { isSourceBoardImage, OptimizedProductImage } from "./OptimizedProductImage";
import nextConfig from "../next.config";

const blobHost = "https://store.public.blob.vercel-storage.com";
const sha = "a".repeat(64);

test("recognizes only immutable source-board Blob URLs", () => {
  assert.equal(isSourceBoardImage(`${blobHost}/products/boards/1Ab_Cd-9/${sha}.jpg`), true);
  assert.equal(isSourceBoardImage(`${blobHost}/products/boards/1Ab_Cd-9/${sha}.jpg?download=1`), true);
  assert.equal(isSourceBoardImage(`${blobHost}/products/boards/1Ab_Cd-9/${sha}.png`), true);
});

test("does not change presentation rules for legacy, malformed, or foreign URLs", () => {
  assert.equal(isSourceBoardImage(`${blobHost}/products/item/sku-01.jpg`), false);
  assert.equal(isSourceBoardImage(`${blobHost}/products/boards/source/not-a-sha.jpg`), false);
  assert.equal(isSourceBoardImage(`https://example.com/products/boards/source/${sha}.jpg`), false);
  assert.equal(isSourceBoardImage("/uploads/products/item/photo.jpg"), false);
  assert.equal(isSourceBoardImage(null), false);
});

test("restored source boards keep the immutable source ID and digest convention", () => {
  assert.equal(isSourceBoardImage(`${blobHost}/products/boards/restored-source-42/${sha}.jpg`), true);
  assert.equal(isSourceBoardImage(`${blobHost}/products/boards/restored-source-42/${sha.slice(1)}.jpg`), false);
  assert.equal(isSourceBoardImage(`http://store.public.blob.vercel-storage.com/products/boards/source/${sha}.jpg`), false);
});

test("optimized and fallback images mark only boards for gallery containment", () => {
  for (const src of ["/uploads/package-model.jpg", "https://external.example/package-clean-model.jpg"]) {
    const image = OptimizedProductImage({ src, alt: "Produto", className: "product-gallery-image" });
    assert.match(image?.props.className || "", /product-gallery-image package-board-image/);
  }
  const source = OptimizedProductImage({ src: `${blobHost}/products/boards/restored/${sha}.jpg`, alt: "Produto", fill: true });
  assert.equal(source?.props.className, "source-board-image");
  const photo = OptimizedProductImage({ src: "/uploads/photo.jpg", alt: "Produto" });
  assert.equal(photo?.props.className, undefined);
});

test("source board previews preserve the whole frame in cards and gallery", () => {
  const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  assert.match(css, /\.product-image img\.source-board-image,\s*\.product-gallery-thumbs img\.source-board-image\s*\{\s*object-fit: contain;/);
  assert.match(css, /\.product-card:hover \.product-image img\.source-board-image\s*\{\s*transform: none;/);
});

const oldCardSizes = "(min-width: 1180px) 23vw, (min-width: 760px) 31vw, 50vw";
const photo = "/uploads/products/rg/photo-1.jpg";

function previewWidths(props: { srcSet: string; src: string }, original: string) {
  const list = props.srcSet.split(", ").map((item) => {
    const [candidate, descriptor] = item.split(" ");
    const url = new URL(candidate, "https://rosagiro.com.br");
    assert.equal(url.pathname, "/_next/image");
    assert.equal(url.searchParams.get("url"), original);
    assert.equal(url.searchParams.get("q"), "75");
    assert.equal(descriptor, url.searchParams.get("w") + "w");
    return Number(url.searchParams.get("w"));
  });
  assert.ok(props.srcSet.includes(props.src + " "));
  return list;
}

test("only ordinary catalog and home cards use layout-specific sizes", () => {
  const props = { src: photo, alt: "Foto", fill: true, sizes: oldCardSizes };
  const image = OptimizedProductImage({ ...props, cardLayout: "catalog" });
  assert.notEqual(image?.type, "img");
  assert.equal(image?.props.src, photo);
  assert.equal(image?.props.alt, "Foto");
  assert.match(image?.props.sizes, /960px.*25vw - 50px.*680px/);
  assert.match(OptimizedProductImage({ ...props, cardLayout: "home" })?.props.sizes, /1660px.*380px/);
  assert.equal(OptimizedProductImage(props)?.props.sizes, oldCardSizes);
});

test("only fixed small previews use a bounded srcset, leaving large gallery images intact", () => {
  for (const width of [64, 72, 80, 96]) {
    const image = OptimizedProductImage({ src: photo, alt: "", width, height: width, sizes: width + "px" });
    const candidates = previewWidths(image?.props, photo);
    assert.deepEqual(candidates, [64, 96, 128, 256, 384].filter((w) => w >= width));
    assert.ok(Math.max(...candidates) >= 4 * width);
    assert.equal(image?.props.alt, "");
  }
  for (const props of [{ priority: true, fill: true, sizes: "100vw" }, { sizes: "96vw", width: 1200, height: 1200 }]) {
    const image = OptimizedProductImage({ src: photo, alt: "Produto", ...props });
    assert.notEqual(image?.type, "img");
    assert.equal(image?.props.src, photo);
    assert.equal(image?.props.sizes, props.sizes);
  }
});

test("source, masked and packaging boards keep the original sampling and fallback links", () => {
  for (const src of [`${blobHost}/products/boards/source/${sha}.jpg`, "/catalog/consulta/board-" + sha.slice(0,24) + ".webp", "/uploads/package-clean-example.jpg"]) {
    const image = OptimizedProductImage({ src, alt: "Arte", fill: true, sizes: oldCardSizes, cardLayout: "catalog" });
    assert.notEqual(image?.type, "img");
    assert.equal(image?.props.sizes, oldCardSizes);
    assert.equal(image?.props.src, src);
    // Standalone Node lacks Next's build-time injection of remotePatterns.
    if (src.startsWith("/")) {
      const thumb = OptimizedProductImage({ src, alt: "", sizes: "72px", width: 72, height: 72 });
      assert.deepEqual(previewWidths(thumb?.props, src), [96, 128, 256, 384]);
    } else {
      assert.ok(nextConfig.images?.remotePatterns?.some((rule) =>
        rule.hostname === "**.public.blob.vercel-storage.com" && rule.protocol === "https"));
    }
  }
  for (const src of ["/example.svg", "https://example.com/photo.png"]) {
    const image = OptimizedProductImage({ src, alt: "Arte", sizes: "72px" });
    assert.equal(image?.props.src, src);
    assert.equal(image?.props.srcSet, undefined);
  }
});
