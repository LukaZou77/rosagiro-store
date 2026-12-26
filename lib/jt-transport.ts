import "server-only";
import { releaseFreight } from "./jt-release-transport";
import { isJtReleaseCheckoutEnabled } from "./jt-lab-mode";
const version = "4323d5f67f30037f70d59f9e5b571879a3ff49bdb8d9149bfc5e40327f3184e0";

export async function freightRequest(_port: number, action: "quote" | "prepare", data: object): Promise<Response> {
  const body = JSON.stringify(data);
  if (Buffer.byteLength(body) > 65536 || !isJtReleaseCheckoutEnabled()) throw Error("Freight request unavailable");
  return releaseFreight(action, body, version);
}
