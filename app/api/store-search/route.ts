import { prisma } from "@/lib/db";
import { retiredProductSlugs } from "@/lib/catalog-redirects";
import { correctionFor, getStoreMatches } from "@/lib/store-search-server";
import { productDisplayName, publicBrandName } from "@/lib/display-text";
import { productWholesalePackagePieces } from "@/lib/product-wholesale";
import { storefrontPhoto } from "@/lib/consultation-photos";
import { requiresCatalogConfirmation } from "@/lib/catalog-review";
import type { SearchAnswer } from "@/lib/store-search";

export async function GET(request:Request) {
  const query=new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if(query.length < 2 || query.length > 120) return Response.json({products:[]});
  const candidates=await getStoreMatches(query);
  const correction = candidates.size ? undefined : await correctionFor(query);
  // A corrected word may preview results. An approximate model number is a suggestion only.
  const matches = correction && !/\d/.test(query) ? await getStoreMatches(correction) : candidates;
  const ids=Array.from(matches).sort((a,b)=>a[1].rank-b[1].rank).map(([id])=>id);
  const codeIds=ids.filter(id=>matches.get(id)!.rank<3);
  const rows=ids.length ? await prisma.product.findMany({
    where:{id:{in:codeIds.length?codeIds:ids},active:true,deletedAt:null,slug:{notIn:retiredProductSlugs}},
    orderBy:[{featuredRank:"asc"},{slug:"asc"}],take:5,
    select:{slug:true,name:true,image:true,brand:{select:{name:true}},baseBoxPieces:true,baseBoxPriceCents:true,
      stockStatus:true,priceCents:true,wholesalePackage:true,descriptionPt:true,promotionEnabled:true,promotionPackagePriceCents:true}
  }):[];
  const products=rows.map(p=>({slug:p.slug,name:productDisplayName(p.name,p.brand.name),
    photo:storefrontPhoto(p, p.image), brand:publicBrandName(p.brand.name),
    pieces:requiresCatalogConfirmation(p)?null:productWholesalePackagePieces(p)}));
  const answer:SearchAnswer={products,correction};
  return Response.json(answer,{headers:{"Cache-Control":"private, max-age=15","X-Robots-Tag":"noindex"}});
}
