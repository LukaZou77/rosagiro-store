import "server-only";
import { createHash } from "node:crypto";
import { after } from "next/server";
import { isJtCheckoutEnabled, validJtItems } from "./jt-freight";
import { readProfiles, transport } from "./jt-profiles";
import { reviewQuoteResult, type JtRate } from "./jt-quote-core";
import { jtQuoteCurrent } from "./jt-rate-validity";
import type { CartSummary } from "./cart-summary";

// Display only. Payment and order creation always recheck the current service.
// A store instance can reuse its own recent result only after a new full cart review.
type Answer = JtRate | "hold" | null;
type Entry = { at: number; result: Promise<Answer>; done: boolean };
const inProcess = new Map<string, Entry>();
const maxEntries = 512;
const current = (at:number,now:number) => jtQuoteCurrent(at,now) && now-at<30_000;

export async function reviewedDisplay(items:unknown, cep:string, cart:CartSummary, summary:boolean, force=false) {
  if (!isJtCheckoutEnabled() || !validJtItems(items) || !/^\d{8}$/.test(cep) || cep==="00000000" ||
      !cart.packageReady || cart.error || cart.orderLimitNotice || cart.lines.length!==items.length ||
      !cart.lines.every((l,i)=>l.available && l.packageValid && l.slug===items[i].slug &&
        l.quantity===items[i].quantity && l.requestedQuantity===l.quantity) ||
      cart.lines.reduce((n,l)=>n+l.lineTotalCents,0)!==cart.subtotalCents) return null;
  const extra=transport(readProfiles(cart));
  if (!extra) return null;
  const now=Date.now();
  const input={cep,items:items.map(({slug,quantity})=>({slug,quantity})),goodsCents:cart.subtotalCents,extra};
  const packages=cart.lines.map(l=>[l.packagePieces,l.packagePriceCents,l.lineTotalCents]);
  const key=createHash("sha256").update(JSON.stringify([input,packages,process.env.VERCEL_DEPLOYMENT_ID])).digest("hex");
  let found=inProcess.get(key);
  if (found && (force || !current(found.at,now) || (!summary && found.done))) {
    inProcess.delete(key);
    found=undefined;
  }
  if (!found) {
    const entry:Entry={at:now,done:false,result:reviewQuoteResult(input).catch(()=>null)};
    found=entry;
    if (inProcess.size>=maxEntries) inProcess.delete(inProcess.keys().next().value!);
    inProcess.set(key,entry);
    void entry.result.then(rate=>{
      entry.done=true;
      if ((!rate||rate==="hold"||!current(entry.at,Date.now())) && inProcess.get(key)===entry) inProcess.delete(key);
    });
  }
  let timer:ReturnType<typeof setTimeout>|undefined;
  try {
    // A slow freight service must not hold up quantity edits or pickup selection.
    const pending=found.result;
    const result=summary ? await Promise.race([pending,
       new Promise<"slow">(done=>{timer=setTimeout(()=>done("slow"),180);})]) : await pending;
    if (result==="slow") {
      try { after(async()=>{await pending;}); } catch { /* No Next request lifecycle. */ }
      return null;
    }
    if (!current(found.at,Date.now()) || !isJtCheckoutEnabled() || !result) return null;
    if (result==="hold") return {status:"confirmar_com_atendimento"};
    return {freteCentavos:result.freteCentavos,prazoDias:result.prazoDias};
  } finally { clearTimeout(timer); }
}
