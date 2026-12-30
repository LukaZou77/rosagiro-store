import { rateForCep } from "@/lib/proposal-freight";
import { reviewedDisplay } from "@/lib/jt-review-display";
import { NextResponse } from "next/server";
import { separateFreightNotice } from "@/lib/freight-policy";

import { isJtCheckoutEnabled, releaseUnavailable, validJtItems } from "@/lib/jt-freight";

const headers = { "Cache-Control": "private, no-store" };
const review = () => NextResponse.json({ status: "confirmar_com_atendimento" }, { headers });

async function boundedJson(request:Request) {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json" ||
      Number(request.headers.get("content-length"))>131072 || !request.body) return null;
  const reader=request.body.getReader();
  const text=new TextDecoder("utf-8",{fatal:true});
  let bytes=0, body="";
  try {
    while (true) {
      const next=await reader.read();
      if (next.done) break;
      if ((bytes+=next.value.byteLength)>131072) { await reader.cancel(); return null; }
      body+=text.decode(next.value,{stream:true});
    }
    return JSON.parse(body+text.decode());
  } finally { reader.releaseLock(); }
}

export async function POST(request: Request) {
  if (releaseUnavailable()) return review();
  if (isJtCheckoutEnabled() && request) {
    try {
      const input = await boundedJson(request);
      if (typeof input?.cep !== "string" || !/^\d{5}-?\d{3}$/.test(input.cep) || !validJtItems(input.items)) return review();
      if ("proposalToken" in input) {
        const { reviewProposal } = await import("@/lib/proposal-store");
        const proposal = await reviewProposal(input.proposalToken, input.items, input.reviewedSubtotalCents);
        if (!proposal) return review();
        if (proposal.manualFreight) {
          const rate = rateForCep(proposal.manualFreight, input.cep);
          return rate ? NextResponse.json(rate, { headers }) : review();
        }
        const { quoteJtFreight } = await import("@/lib/jt-freight");
        const rate = await quoteJtFreight({
          cep: input.cep.replace("-", ""), goodsCents: input.reviewedSubtotalCents,
          items: proposal.orderLines.map(line => ({ slug:line.productSlug, quantity:line.quantity })),
          profiles: proposal.profiles
        });
        return rate ? NextResponse.json(rate, { headers }) : review();
      }
      const { reviewStoreCart } = await import("@/lib/cart-review-server");
      const cart = await reviewStoreCart({ items: input.items, summaryOnly: true }, "jt-quote");
      if (!cart.packageReady || cart.lines.length !== input.items.length ||
          cart.lines.some((line,i) => line.slug !== input.items[i].slug || line.quantity !== input.items[i].quantity) ||
          cart.subtotalCents !== input.reviewedSubtotalCents) return review();
      const rate = await reviewedDisplay(input.items,input.cep.replace("-", ""),cart,false,input.forceRequote===true);
      return rate ? NextResponse.json(rate, { headers }) : review();
    } catch { return review(); }
  }
  // The existing production policy stays unchanged until release checkout is enabled.
  return NextResponse.json(
    {
      status: "SEPARATE_PAYMENT",
      message: `${separateFreightNotice} Atualize a página para continuar o pagamento dos produtos.`,
      options: [],
      productWeightGrams: 0,
      billableWeightGrams: 0
    },
    { status: 410 }
  );
}
