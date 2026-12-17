import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import photos from "@/lib/consultation-photos.json";

// Immutable display assets generated on first request. Neither remote URL nor
// redaction coordinates are supplied by the visitor. Never fall back to a quote.
export const dynamic = "force-static";
const entries = new Map(photos.filter(row => row.key).map(row => [row.key, row]));
const board = "/catalog/rg-20261216/is104-9b18c93b49.png";

async function original(src: string) {
  if (src === board) {
    return readFile(path.join(process.cwd(), "public/catalog/rg-20261216/is104-9b18c93b49.png"));
  }
  if (!src.startsWith("https://jqphak399n3b6nli.public.blob.vercel-storage.com/products/")) throw Error("Invalid board");
  const response = await fetch(src, { redirect: "error", signal: AbortSignal.timeout(12000), cache: "no-store" });
  if (!response.ok) throw Error("Board unavailable");
  return Buffer.from(await response.arrayBuffer());
}

export async function GET(_request: Request, { params }: { params: Promise<{ asset: string }> }) {
  const { asset } = await params;
  const entry = entries.get(asset);
  if (!entry) return new Response(null, { status: 404 });
  try {
    const source = await original(entry.src);
    if (createHash("sha256").update(source).digest("hex") !== entry.sha) throw Error("Board changed");
    const masks = entry.boxes.map(([left, top, width, height, rgb]) => ({
      left, top, input: { create: {
        width, height, channels: 3 as const,
        background: { r: rgb >> 16, g: (rgb >> 8) & 255, b: rgb & 255 }
      } }
    }));
    const bytes = await sharp(source).composite(masks).webp({ quality: 92, effort: 3 }).toBuffer();
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": "image/webp",
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff"
      }
    });
  } catch {
    return new Response(null, { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "30" } });
  }
}
