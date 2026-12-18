import type { CartLine } from "@/components/CartCount";
export type DraftLine = CartLine & { name:string; packagePieces:number; packagePriceCents:number };
export function parseDraft(value:string|null):DraftLine[] {
  try {
    const rows:DraftLine[]=JSON.parse(value||"[]");
    const seen=new Set<string>();
    if(!Array.isArray(rows) || !rows.every(row=>{
      if(!row || typeof row.slug!=="string" || !row.slug || seen.has(row.slug) || typeof row.name!=="string")return false;
      seen.add(row.slug);
      return [row.quantity,row.packagePieces,row.packagePriceCents].every(v=>Number.isSafeInteger(v)&&v>0) && row.quantity%row.packagePieces===0;
    }))return [];
    return rows;
  } catch { return []; }
}
export function missingLines(rows:DraftLine[], cart:CartLine[]) {
  const existing=new Map(cart.map(line=>[line.slug,line.quantity]));
  return rows.map(line=>({...line,quantity:line.quantity-(existing.get(line.slug)||0)})).filter(line=>line.quantity>0);
}
