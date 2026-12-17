import Image, { getImageProps } from "next/image";
import { isProductPackageImage } from "@/lib/product-package-images";

type OptimizedProductImageProps = {
  src?: string | null;
  alt: string;
  className?: string;
  sizes?: string;
  cardLayout?: "home" | "catalog";
  priority?: boolean;
  fill?: boolean;
  width?: number;
  height?: number;
  loading?: "eager" | "lazy";
  draggable?: boolean;
};

const SOURCE_BOARD_PATH = /^\/products\/boards\/[^/]+\/[a-f0-9]{64}\.(?:jpe?g|png|webp)$/i;

// Reuse Next's existing URLs and codecs. Changing the global size allowlist
// would invalidate cached links, including links in older indexed HTML.
const thumbnailWidths = new Set([64, 96, 128, 256, 384]);

// Leave headroom for fine print. The home shelf is capped at 1400px; the
// catalog's four columns share the screen with a 280px filter from 960px.
// Other grids and text-heavy artwork retain their original sampling.
const photoCardSizes = {
  home: "(min-width: 1660px) 380px, (min-width: 1180px) 23vw, (min-width: 760px) 31vw, (min-width: 680px) 40vw, 50vw",
  catalog: "(min-width: 1180px) 23vw, (min-width: 960px) calc(25vw - 50px), (min-width: 760px) 31vw, (min-width: 680px) 40vw, 50vw"
};

function thumbnailProps(props: ReturnType<typeof getImageProps>["props"], minWidth: number) {
  const candidates = props.srcSet?.split(", ") ?? [];
  const selected: string[] = [];
  let src = "";
  for (const candidate of candidates) {
    const match = /^(\S+) (\d+)w$/.exec(candidate);
    if (!match) return props;
    const width = Number(match[2]);
    if (width === 256) src = match[1];
    if (width >= minWidth && thumbnailWidths.has(width)) selected.push(candidate);
  }
  // Preserve Next's normal behavior for unoptimized or unfamiliar formats.
  if (!src || !selected.length) return props;
  return { ...props, srcSet: selected.join(", "), src };
}

/**
 * Production board images use an immutable source-ID and SHA-256 key. Keeping
 * this recognition narrow prevents legacy product photos from changing their
 * presentation rules merely because they happen to live in Blob storage.
 */
export function isSourceBoardImage(src?: string | null) {
  if (!src) return false;
  if (/^\/catalog\/consulta\/board-[a-f0-9]{24}\.webp$/.test(src)) return true;
  if (/^\/catalog\/rg-20261216\/(fz50005-b661065118\.jpg|is104-9b18c93b49\.png|ln5502039-10520c9847\.jpg|ln5502038-e8b51d114a\.jpg|ln5502040-7286032824\.jpg)$/.test(src)) return true;
  if (/^\/catalog\/confirmed\/(lr91198|k026-4|la3001-b|lb08-03-3)\.svg$/.test(src)) return true;

  try {
    const url = new URL(src);
    return url.protocol === "https:" && url.hostname.endsWith(".public.blob.vercel-storage.com") && SOURCE_BOARD_PATH.test(url.pathname);
  } catch {
    return false;
  }
}

function canOptimizeImage(src: string) {
  if (/\.svg(?:$|\?)/i.test(src)) return false;
  if (src.startsWith("/")) return true;
  try {
    const url = new URL(src);
    return (
      url.protocol === "https:" &&
      (url.hostname === "rosagiro.com.br" ||
        url.hostname === "www.rosagiro.com.br" ||
        url.hostname.endsWith(".public.blob.vercel-storage.com"))
    );
  } catch {
    return false;
  }
}

export function OptimizedProductImage({
  src,
  alt,
  className,
  sizes,
  cardLayout,
  priority = false,
  fill = false,
  width = 800,
  height = 800,
  loading = "lazy",
  draggable
}: OptimizedProductImageProps) {
  if (!src) return null;

  const sourceBoard = isSourceBoardImage(src);
  const packageBoard = isProductPackageImage(src);
  const imageClassName = [
    className,
    sourceBoard ? "source-board-image" : "",
    packageBoard ? "package-board-image" : ""
  ].filter(Boolean).join(" ") || undefined;

  if (!canOptimizeImage(src)) {
    return (
      <img
        alt={alt}
        className={imageClassName}
        draggable={draggable}
        loading={priority ? "eager" : loading}
        src={src}
      />
    );
  }

  const thumbnail = /^(64|72|80|96)px$/.exec(sizes ?? "");
  if (!priority && loading === "lazy" && thumbnail) {
    const { props } = getImageProps({
      alt,
      className: imageClassName,
      draggable,
      ...(fill ? { fill: true } : { width, height }),
      loading,
      sizes,
      src
    });
    return <img {...thumbnailProps(props, Number(thumbnail[1]))} alt={alt} />;
  }

  if (fill) {
    return (
      <Image
        alt={alt}
        className={imageClassName}
        draggable={draggable}
        fill
        priority={priority}
        sizes={cardLayout && !sourceBoard && !packageBoard ? photoCardSizes[cardLayout] : sizes}
        src={src}
      />
    );
  }

  return (
    <Image
      alt={alt}
      className={imageClassName}
      draggable={draggable}
      height={height}
      loading={priority ? undefined : loading}
      priority={priority}
      sizes={sizes}
      src={src}
      width={width}
    />
  );
}
