import "server-only";
import { getVercelOidcToken } from "@vercel/oidc";
import { checkedCart, readModel } from "./jt-cloud";

const model = "4323d5f67f30037f70d59f9e5b571879a3ff49bdb8d9149bfc5e40327f3184e0";
const endpoint = "https://rg-freight-v253.vercel.app";
const cycle = () => Math.floor((Date.now() - 10_800_000) / 86_400_000);
const headers = { "Cache-Control": "private, no-store" };
type Action = "quote" | "prepare";

// Reserved production pair only. Never follow redirects or accept an origin
// supplied by a caller. The release gate must also approve the database.
export function hasReleaseEndpoint() {
  const e = process.env;
  return typeof window === "undefined" && e.VERCEL === "1" && e.NODE_ENV === "production" &&
    e.VERCEL_ENV === "production" && e.VERCEL_TARGET_ENV === "production" &&
    /^prj_[A-Za-z0-9]+$/.test(e.VERCEL_PROJECT_ID ?? "") &&
    e.VERCEL_PROJECT_ID === e.RG_JT_RELEASE_PROJECT_ID && e.RG_JT_RELEASE_ORIGIN === endpoint &&
    /^https:\/\/(www\.)?rosagiro\.com\.br\/?$/.test(e.NEXT_PUBLIC_SITE_URL ?? "") &&
    e.RG_JT_RELEASE_CHECKOUT === "1" && e.RG_JT_RELEASE_DISPATCH === "1" &&
    e.NEXT_PUBLIC_RG_FREIGHT_COPY === "combined-release" && e.PAYMENT_MODE === "mercado_pago_live" &&
    !e.RG_JT_CLOUD && !e.RG_JT_MTLS_LOCAL && !e.RG_JT_TEST_SERVICE && !e.RG_JT_CHECKOUT_LOCAL &&
    !e.RG_STAGE7_PRIVATE && !e.VERCEL_OIDC_TOKEN_FILE && e.ENABLE_SIMULATED_PAYMENTS !== "true" &&
    e.NEXT_PUBLIC_RG_STAGE7_TRIAL !== "1" && /^[A-F0-9]{64}$/.test(e.RG_JT_RELEASE_KEY ?? "");
}

export async function releaseFreight(action: Action, body: string, version: string): Promise<Response> {
  const failure = () => Response.json(action === "prepare" ? { ready:false } :
    { status:"confirmar_com_atendimento" }, {status:503,headers});
  try {
    if (!hasReleaseEndpoint() || version !== model || !["prepare","quote"].includes(action)) return failure();
    const cart = checkedCart(action,body);
    const started = cycle(), secret = process.env.RG_JT_RELEASE_KEY;
    const project = process.env.VERCEL_PROJECT_ID;
    const signal = AbortSignal.timeout(5500);
    const active = () => hasReleaseEndpoint() && started === cycle() && !signal.aborted &&
      project === process.env.VERCEL_PROJECT_ID && secret === process.env.RG_JT_RELEASE_KEY;
    const identity = await Promise.race([getVercelOidcToken(),
      new Promise<null>(ok=>signal.addEventListener("abort",()=>ok(null),{once:true}))]);
    if (!active() || !identity || typeof identity !== "string" || /\s/.test(identity)) return failure();
    const res = await fetch(endpoint + "/api/" + action, {
      method:"POST",redirect:"error",cache:"no-store",credentials:"omit",signal,body:cart.body,
      headers:{"content-type":"application/json","x-rg-model":model,
        "x-rg-day":new Date(started*86400000).toISOString().slice(0,10),
        "x-vercel-trusted-oidc-idp-token":identity,authorization:"Bearer "+secret}
    });
    const data = await readModel(res,started);
    if (!active() || !data || typeof data !== "object" || Array.isArray(data)) return failure();
    const n=Object.keys(data).length;
    if(action==="prepare" && n===1 && typeof data.ready==="boolean")
      return Response.json({ready:data.ready},{headers});
    if(action!=="quote")return failure();
    if(n===1 && data.status==="confirmar_com_atendimento")
      return Response.json({status:"confirmar_com_atendimento"},{status:422,headers});
    const {freteCentavos,prazoDias}=data;
    if(n===2 && Number.isSafeInteger(freteCentavos) && freteCentavos>0 &&
        freteCentavos<=2147483647-cart.goodsCents && Number.isSafeInteger(prazoDias) &&
        prazoDias>0 && prazoDias<=365) return Response.json({freteCentavos,prazoDias},{headers});
  } catch { /* No provider details in buyer responses. */ }
  return failure();
}
