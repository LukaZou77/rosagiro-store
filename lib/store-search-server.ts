import "server-only";
import { prisma } from "./db";
import { findCatalogCodeMatches } from "./catalog-code-search";
import { foldSearch, nearTerm, termsFor } from "./store-search";
import { unstable_cache } from "next/cache";

// This vocabulary never contains prices or inventory. Recheck visibility on
// each actual product read, even when matching an older spelling suggestion.
const dictionary = unstable_cache(async () => {
  const rows = await prisma.$queryRaw<Array<{term: string}>>`
    SELECT DISTINCT term FROM (
      SELECT unnest(regexp_split_to_array(lower(p.name), '[^[:alnum:]]+')) AS term FROM "Product" p
        WHERE p.active AND p."deletedAt" IS NULL
      UNION SELECT p.mpn FROM "Product" p WHERE p.active AND p."deletedAt" IS NULL
      UNION SELECT sku.code FROM "ProductSku" sku JOIN "Product" p ON p.id=sku."productId"
        WHERE p.active AND p."deletedAt" IS NULL AND sku.active
      UNION SELECT name FROM "Brand"
    ) words WHERE length(term) BETWEEN 4 AND 40 ORDER BY term
  `;
  return rows.map(row => row.term);
}, ["store-spelling-v1"], {revalidate:600});
export async function correctionFor(query: string) {
  const key = foldSearch(query).replaceAll(" ", "");
  if(key.length < 4 || key.length > 40) return;
  const words = await dictionary();
  const isCode = /\d/.test(key);
  return words.find(word => /\d/.test(word) === isCode && nearTerm(key, foldSearch(word).replaceAll(" ", "")));
}
export async function getStoreMatches(query: string) {
  const matches = await findCatalogCodeMatches(prisma, query);
  const terms = termsFor(query);
  if (!terms.length || terms[0].length < 2 || query.length > 120 || /\d/.test(query)) return matches;
  const patterns = terms.map(word => "%" + word + "%");
  const ids = await prisma.$queryRaw<Array<{id:string}>>`
    SELECT p.id FROM "Product" p JOIN "Brand" b ON b.id=p."brandId"
    WHERE p.active AND p."deletedAt" IS NULL AND
    regexp_replace(translate(lower(concat_ws(' ',p.name,b.name,p.subcategory)),
      'áàâãäéèêëíìîïóòôõöúùûüçñ','aaaaaeeeeiiiiooooouuuucn'), '[^a-z0-9]+', ' ', 'g')
    LIKE ANY (${patterns}::text[])
  `;
  for(const {id} of ids) if(!matches.has(id)) matches.set(id,{rank:3,storedCode:false,codes:[]});
  return matches;
}
