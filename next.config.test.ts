import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import nextConfig from "@/next.config";

test("redirects the www host permanently to the canonical domain", async () => {
  assert.equal(typeof nextConfig.redirects, "function");
  const redirects = await nextConfig.redirects!();
  const canonicalHostRedirect = redirects.find((redirect) =>
    redirect.has?.some((condition) => condition.type === "host" && condition.value === "www.rosagiro.com.br")
  );

  assert.equal(canonicalHostRedirect?.destination, "https://rosagiro.com.br/:path*");
  assert.equal(canonicalHostRedirect?.permanent, true);
});

test("only verified duplicates have exact single-hop 301s", async () => {
  const products = (await nextConfig.redirects!()).filter((rule) => rule.source.startsWith("/produto/"));
  assert.deepEqual(products, [
    { source: "/produto/agua-micelar-dermachem-acido-salicilico-7908346903548", destination: "/produto/agua-micelar-acido-salicilico-dermachem-250ml", statusCode: 301 },
    { source: "/produto/ardell-cola-para-cilios-individuais-lashtite-dark-adhesive-9cd94ee6", destination: "/produto/ardell-cola-escura-para-cilios-individuais-lashtite-234716", statusCode: 301 },
    { source: "/produto/sabonete-liquido-lovely-pitaya-rosa-mosqueta-face-beautiful-fb478-u", destination: "/produto/sabonete-liquido-lovely-pitaya-rosa-mosqueta-face-beautiful-fb478", statusCode: 301 }
  ]);
});

test("sends noindex headers on customer transaction routes", async () => {
  assert.equal(typeof nextConfig.headers, "function");
  const headerRules = await nextConfig.headers!();
  const expectedSources = ["/carrinho", "/checkout", "/pedido/:path*", "/pagamento-simulado/:path*"];

  for (const source of expectedSources) {
    const rule = headerRules.find((item) => item.source === source);
    const robotsHeader = rule?.headers.find((header) => header.key === "X-Robots-Tag");
    assert.equal(robotsHeader?.value, "noindex, nofollow, noarchive", source);
  }
});

test("allows ViaCEP address lookup only through the global connect CSP directive", async () => {
  assert.equal(typeof nextConfig.headers, "function");
  const headerRules = await nextConfig.headers!();
  const globalRule = headerRules.find((rule) => rule.source === "/:path*");
  const csp = globalRule?.headers.find((header) => header.key === "Content-Security-Policy")?.value;
  const directives = new Map((csp ?? "").split("; ").map((directive) => {
    const [name, ...sources] = directive.split(" ");
    return [name, sources] as const;
  }));

  assert.deepEqual(directives.get("connect-src")?.filter((source) => source.includes("viacep")), ["https://viacep.com.br"]);
  assert.equal(directives.get("script-src")?.some((source) => source.includes("viacep")), false);
});

test("immutable caching is restricted to the five verified catalog image revisions", async () => {
  const rules = await nextConfig.headers!();
  const immutable = rules.filter((rule) => rule.headers.some((header) =>
    header.key.toLowerCase() === "cache-control" && header.value.includes("immutable")));
  assert.deepEqual(immutable.map((rule) => rule.source).sort(), [
    "/catalog/rg-20261216/fz50005-b661065118.jpg",
    "/catalog/rg-20261216/is104-9b18c93b49.png",
    "/catalog/rg-20261216/ln5502038-e8b51d114a.jpg",
    "/catalog/rg-20261216/ln5502039-10520c9847.jpg",
    "/catalog/rg-20261216/ln5502040-7286032824.jpg"
  ]);
  for (const rule of immutable) {
    assert.deepEqual(rule.headers, [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }]);
    const bytes = await readFile(path.join(import.meta.dirname, "public", rule.source.slice(1)));
    const fingerprint = createHash("sha256").update(bytes).digest("hex").slice(0, 10);
    assert.match(rule.source, new RegExp(`-${fingerprint}\\.(jpg|png)$`));
  }
  assert.equal(nextConfig.images?.minimumCacheTTL, undefined);
});
