import { parseArgs } from "node:util";

const MAX_INBOX_ID = 9_223_372_036_854_775_807n;
const usage = "node scripts/rg-whatsapp-inbox.mjs [--after ID] [--limit 1-100] [--include-content]";

function inboxUrl(origin, after, limit, includeContent) {
  const url = new URL(origin);
  const isOfficial = url.origin === "https://rosagiro.com.br";
  const isLocal = ["http:", "https:"].includes(url.protocol) &&
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);

  if ((!isOfficial && !isLocal) || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("Use the canonical RosaGiro HTTPS origin or a loopback origin.");
  }

  url.pathname = "/api/integrations/ycloud/inbox";
  url.searchParams.set("after", after);
  url.searchParams.set("limit", limit);
  if (includeContent) url.searchParams.set("includeContent", "true");
  return url;
}

async function main() {
  let values;
  try {
    ({ values } = parseArgs({
      options: {
        after: { type: "string", default: "0" },
        limit: { type: "string", default: "25" },
        "include-content": { type: "boolean" },
        help: { type: "boolean" }
      }
    }));
  } catch {
    throw new Error(usage);
  }

  if (values.help) {
    console.log(usage);
    console.log("Set RG_WHATSAPP_INBOX_ORIGIN and RG_WHATSAPP_READ_TOKEN in your environment.");
    console.log("On Windows, scripts/rg-whatsapp-inbox.ps1 can read the current user's protected credential.");
    return;
  }
  if (!/^(0|[1-9][0-9]{0,18})$/.test(values.after) || BigInt(values.after) > MAX_INBOX_ID ||
      !/^(?:[1-9][0-9]?|100)$/.test(values.limit)) {
    throw new Error(usage);
  }

  const origin = process.env.RG_WHATSAPP_INBOX_ORIGIN;
  const token = process.env.RG_WHATSAPP_READ_TOKEN;
  if (!origin || !token || !/^[\x21-\x7e]+$/.test(token)) {
    throw new Error("Set RG_WHATSAPP_INBOX_ORIGIN and RG_WHATSAPP_READ_TOKEN in your environment.");
  }

  let url;
  try {
    url = inboxUrl(origin, values.after, values.limit, values["include-content"]);
  } catch {
    throw new Error("Use the canonical RosaGiro HTTPS origin or a loopback origin.");
  }

  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(10_000)
  }).catch(() => {
    throw new Error("Inbox request failed or attempted a redirect.");
  });

  if (!response.ok) throw new Error(`Inbox request failed with HTTP ${response.status}.`);
  const result = await response.json().catch(() => {
    throw new Error("Inbox returned an invalid JSON response.");
  });
  if (result?.ok !== true || !Array.isArray(result.messages) ||
      typeof result.nextCursor !== "string" || typeof result.hasMore !== "boolean") {
    throw new Error("Inbox returned an unexpected response.");
  }
  if (!values["include-content"]) {
    result.messages = result.messages.map(({ id, sender, recipient, messageType, receivedAt }) => ({
      id, sender, recipient, messageType, receivedAt
    }));
  }
  console.log(JSON.stringify(result, null, 2));
}

try {
  await main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
