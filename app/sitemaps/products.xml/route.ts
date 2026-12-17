import { productSitemapEntries, sitemapXml, xmlResponse } from "@/lib/sitemaps";

export const revalidate = 900;

export async function GET() {
  return xmlResponse(sitemapXml(await productSitemapEntries()), "public, s-maxage=900, stale-while-revalidate=60");
}
