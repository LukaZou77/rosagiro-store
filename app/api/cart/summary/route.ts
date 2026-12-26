import { reviewedDisplay } from "@/lib/jt-review-display";
import { isJtCheckoutEnabled } from "@/lib/jt-freight";
import { NextResponse } from "next/server";
import { reviewStoreCart } from "@/lib/cart-review-server";
import { scheduleJtPacking } from "@/lib/jt-prepare";
import { siteConfig } from "@/lib/site-config";

export async function POST(request: Request) {
  try {
    const payload = await request.json();
    const cart = await reviewStoreCart(payload);
    if (!payload?.previewOnly && request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() === "application/json" &&
        !(Number(request.headers.get("content-length")) > 131072)) {
      if (isJtCheckoutEnabled() && !payload?.summaryOnly && typeof payload?.restoreCep==="string" &&
          /^\d{8}$/.test(payload.restoreCep) && payload.restoreCep!=="00000000") {
        const displayRate=await reviewedDisplay(payload.items,payload.restoreCep,cart,true).catch(()=>null);
        return NextResponse.json(displayRate ? {...cart,displayRate} : cart,
          {headers:{"Cache-Control":"private, no-store"}});
      }
      scheduleJtPacking(payload?.items, cart);
    }
    return NextResponse.json(cart);
  } catch (error) {
    console.error(error);
    return NextResponse.json(
      {
        lines: [],
        subtotalCents: 0,
        discountCents: 0,
        totalCents: 0,
        minimumOrderCents: siteConfig.wholesale.minimumOrderCents,
        remainingToMinimumCents: siteConfig.wholesale.minimumOrderCents,
        minimumReached: false,
        packageReady: false,
        recommendations: [],
        error: "Não foi possível resumir o carrinho agora."
      },
      { status: 500 }
    );
  }
}
