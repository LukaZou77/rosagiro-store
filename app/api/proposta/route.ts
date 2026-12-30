import { sameOriginRequest } from "@/lib/order-access-core";
import { readProposal } from "@/lib/proposal-store";
import { isProposalToken } from "@/lib/proposal-core";

const headers = { "Cache-Control":"private, no-store", "X-Robots-Tag":"noindex, nofollow" };
const missing = () => Response.json({unavailable:true},{status:404,headers});

export async function POST(request:Request) {
  if (!sameOriginRequest(request.url,request.headers.get("origin")) ||
      request.headers.get("content-type")?.split(";")[0] !== "application/json" ||
      Number(request.headers.get("content-length")) > 256) return missing();
  const token = (await request.json().catch(()=>null))?.token;
  if (!isProposalToken(token)) return missing();
  const proposal = await readProposal(token);
  if (!proposal) return missing();
  const { manualFreight } = proposal;
  return Response.json({
    delivery: manualFreight ? {
      freteCentavos: manualFreight.freteCentavos, prazoDias: manualFreight.prazoDias,
      validUntil: manualFreight.validUntil.toISOString()
    } : null,
    enabled:proposal.row.enabled, expiresAt:proposal.row.expiresAt.toISOString(), summary:proposal.summary
  },{headers});
}
