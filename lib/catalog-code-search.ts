import type { Prisma } from "@/src/generated/prisma/client";

// Match the supplier's full code, retaining punctuation other than spaces and
// dashes so a variant suffix or a meaningful dot can't disappear.
const separators = "[[:space:]\u00a0\u202f\u2010-\u2015-]";
const codeCharacters = /^[a-z0-9.\s\u2010-\u2015-]+$/i;

function compactCode(code: string) {
  return code.replace(/[\s\u2010-\u2015-]/g, "").toLowerCase();
}

export type CatalogCodeMatches = Map<string, { rank: number; codes: string[] }>;

export async function findCatalogCodeMatches(
  db: Pick<Prisma.TransactionClient, "$queryRaw">,
  search: string
): Promise<CatalogCodeMatches> {
  const matches: CatalogCodeMatches = new Map();
  const query = search.trim();
  if (query.length > 80 || !codeCharacters.test(query)) return matches;
  const compact = compactCode(query);
  if (!/^[a-z0-9]/.test(compact)) return matches;

  // Older imports may only carry the parent code at the end of the title.
  // Restrict that fallback to model-like tokens and keep the full SKU match exact.
  const titlePattern = /^[a-z].*\d/.test(compact)
    ? `(?i)(?:^|[[:space:](])(${Array.from(compact, (char) => char === "." ? "\\." : char).join(`${separators}*`)})(?:[[:space:]]*\\))?[[:space:]]*$`
    : null;

  const rows = await db.$queryRaw<Array<{ productId: string; code: string }>>`
    SELECT p.id AS "productId", p.mpn AS code
    FROM "Product" p
    WHERE p.active AND p."deletedAt" IS NULL
      AND lower(regexp_replace(p.mpn, ${separators}, '', 'g')) = ${compact}
    UNION
    SELECT sku."productId", sku.code
    FROM "ProductSku" sku
    JOIN "Product" p ON p.id = sku."productId"
    WHERE sku.active AND p.active AND p."deletedAt" IS NULL
      AND lower(regexp_replace(sku.code, ${separators}, '', 'g')) = ${compact}
    UNION
    SELECT p.id, substring(p.name FROM ${titlePattern}::text)
    FROM "Product" p
    WHERE p.active AND p."deletedAt" IS NULL
      AND p.name ~ ${titlePattern}::text
  `;
  const ranked = rows.map(({ productId, code }) => ({
    productId,
    code,
    rank: code === query ? 0 : code.toLowerCase() === query.toLowerCase() ? 1 : 2
  })).sort((a, b) => a.rank - b.rank || a.code.localeCompare(b.code));

  for (const row of ranked) {
    const current = matches.get(row.productId);
    if (current) current.codes.push(row.code);
    else matches.set(row.productId, { rank: row.rank, codes: [row.code] });
  }
  return matches;
}

export function compareCatalogCodeMatches(matches: CatalogCodeMatches, a: string, b: string) {
  return (matches.get(a)?.rank ?? 3) - (matches.get(b)?.rank ?? 3);
}
