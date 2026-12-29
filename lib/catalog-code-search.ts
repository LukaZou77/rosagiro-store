import type { Prisma } from "@/src/generated/prisma/client";

// Match the supplier's full code, retaining punctuation other than spaces and
// dashes so a variant suffix or a meaningful dot can't disappear.
const separators = "[[:space:]\u00a0\u202f\u2010-\u2015-]";
const codeCharacters = /^[a-z0-9.\s\u2010-\u2015-]+$/i;
const productQuantity = /\s\d+\s*(?:ml|mg|g|kg|l|mm|cm|m|oz|un|unidades?|tons?)\.?$/i;

function compactCode(code: string) {
  return code.replace(/[\s\u2010-\u2015-]/g, "").toLowerCase();
}

export function catalogCodeTerms(search: string) {
  const input = search.trim();
  if (input.length > 80 || !codeCharacters.test(input)) return null;
  // Only the retired Lovely Pitaya listing shares its exact product with FB478.
  const query = compactCode(input) === "fb478u" ? "FB478" : input;
  const compact = compactCode(query);
  if (!/^[a-z0-9]/.test(compact)) return null;
  const codePattern = Array.from(compact, (char) => char === "." ? "\\." : char).join(`${separators}*`);

  // Older imports may only carry the parent code at the end of the title.
  // Restrict that fallback to model-like tokens and keep the full SKU match exact.
  const titlePattern = /^[a-z]{1,8}\.?\d/.test(compact) && !productQuantity.test(query)
    ? `(?i)(?:^|[[:space:](])(${codePattern})(?:[[:space:]]*\\))?[[:space:]]*$`
    : null;
  return { query, compact, skuPattern: `(?i)^${separators}*${codePattern}${separators}*$`, titlePattern };
}

export type CatalogCodeMatches = Map<string, { rank: number; codes: string[]; storedCode: boolean }>;

// The regular 24-piece listing owns the parent code. Only these separate
// colour listings are eligible for this parent lookup on the offers page.
export function promotionVariantSlugs(query: string) {
  if (query.trim().toUpperCase() !== "LR-F2016") return undefined;
  return ["01", "02", "06"].map((shade) => `base-liquida-matte-love-rain-cover-up-lr-f2016-cor-${shade}`);
}

// Exact legacy references resolve to their current listing. Do not invent a stored SKU.
export const legacyCodeTarget = new Map<string, string>([
  ["g315551374", "disquinhos-fofinhos-de-algodao-dalla-makeup-dl0836"],
  ["rrr53002", "melu-body-splash-luluca-wild-cherry-rr-b5300-2"],
  ["rrr5300", "melu-body-splash-luluca-wild-cherry-rr-b5300-2"],
  ["hbm604", "ruby-rose-corretivo-liquido-so-real-hb-m604-grupos-1-e-2-c-bw10-a-c-bw60"],
  ["hbm604g1", "ruby-rose-corretivo-liquido-so-real-hb-m604-grupos-1-e-2-c-bw10-a-c-bw60"],
  ["hbm604g2", "ruby-rose-corretivo-liquido-so-real-hb-m604-grupos-1-e-2-c-bw10-a-c-bw60"],
  ["7898451960324", "safira-safi-book-meu-diario-de-maquiagem-capa-gatinha-60324"],
  ["7898451967699", "safira-serum-facial-3-em-1-67699"],
  ["amkt004", "estojo-de-maquiagem-amor-anjo-am-kt004"],
  ["pk102", "pink-21-bruma-facial-com-vitamina-c-pk102"]
]);

export async function findCatalogCodeMatches(
  db: Pick<Prisma.TransactionClient, "$queryRaw">,
  search: string
): Promise<CatalogCodeMatches> {
  const matches: CatalogCodeMatches = new Map();
  const terms = catalogCodeTerms(search);
  if (!terms) return matches;
  const { query, skuPattern, titlePattern } = terms;
  const replacement = legacyCodeTarget.get(terms.compact);
  if (replacement) {
    const aliases = await db.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "Product" WHERE active AND "deletedAt" IS NULL AND slug = ${replacement}
    `;
    for (const { id } of aliases) matches.set(id, { rank: 0, codes: [], storedCode: false });
  }

  const rows = await db.$queryRaw<Array<{ productId: string; code: string; storedCode: boolean }>>`
    SELECT p.id AS "productId", p.mpn AS code, true AS "storedCode"
    FROM "Product" p
    WHERE p.active AND p."deletedAt" IS NULL
      AND p.mpn ~ ${skuPattern}
    UNION
    SELECT sku."productId", sku.code, true
    FROM "ProductSku" sku
    JOIN "Product" p ON p.id = sku."productId"
    WHERE sku.active AND p.active AND p."deletedAt" IS NULL
      AND sku.code ~ ${skuPattern}
    UNION
    SELECT p.id, substring(p.name FROM ${titlePattern}::text), false
    FROM "Product" p
    WHERE p.active AND p."deletedAt" IS NULL
      AND p.name ~ ${titlePattern}::text
  `;
  const ranked = rows.map(({ productId, code, storedCode }) => ({
    productId,
    code,
    storedCode,
    rank: code === query ? 0 : code.toLowerCase() === query.toLowerCase() ? 1 : 2
  })).sort((a, b) => a.rank - b.rank || a.code.localeCompare(b.code));

  for (const row of ranked) {
    const current = matches.get(row.productId);
    if (current) {
      if (!current.codes.includes(row.code)) current.codes.push(row.code);
      current.storedCode ||= row.storedCode;
    } else {
      matches.set(row.productId, { rank: row.rank, codes: [row.code], storedCode: row.storedCode });
    }
  }
  return matches;
}

export function compareCatalogCodeMatches(matches: CatalogCodeMatches, a: string, b: string) {
  return (matches.get(a)?.rank ?? 3) - (matches.get(b)?.rank ?? 3);
}
