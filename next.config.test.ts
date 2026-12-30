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
    { source: "/produto/sabonete-liquido-lovely-pitaya-rosa-mosqueta-face-beautiful-fb478-u", destination: "/produto/sabonete-liquido-lovely-pitaya-rosa-mosqueta-face-beautiful-fb478", statusCode: 301 },
    { source: "/produto/amor-anjo-estojo-de-maquiagem-7-em-1-am-kt004-rosa", destination: "/produto/estojo-de-maquiagem-amor-anjo-am-kt004", statusCode: 301 },
    { source: "/produto/disquinhos-fofinhos-de-algodao-dalla-makeup-g315551374", destination: "/produto/disquinhos-fofinhos-de-algodao-dalla-makeup-dl0836", statusCode: 301 },
    { source: "/produto/dermachem-sabonete-facial-de-rosa-mosqueta-para-pele-sensivel-e-extrasseca-666e9981", destination: "/produto/gel-argila-rosa-mosqueta-7908346900660", statusCode: 301 },
    { source: "/produto/body-splash-desodorante-colonia-you-mist-you-luluca-by-melu-rr-r5300", destination: "/produto/melu-body-splash-luluca-wild-cherry-rr-b5300-2", statusCode: 301 },
    { source: "/produto/corretivo-liquido-blow-so-real-ruby-rose-hb-m604", destination: "/produto/ruby-rose-corretivo-liquido-so-real-hb-m604-grupos-1-e-2-c-bw10-a-c-bw60", statusCode: 301 },
    { source: "/produto/corretivo-liquido-blow-so-real-ruby-rose-hb-m604g", destination: "/produto/ruby-rose-corretivo-liquido-so-real-hb-m604-grupos-1-e-2-c-bw10-a-c-bw60", statusCode: 301 },
    { source: "/produto/meu-diario-de-maquiagem-gato-safibook-7898451960324", destination: "/produto/safira-safi-book-meu-diario-de-maquiagem-capa-gatinha-60324", statusCode: 301 },
    { source: "/produto/serum-facial-safira-7898451967699", destination: "/produto/safira-serum-facial-3-em-1-67699", statusCode: 301 },
    { source: "/produto/amor-anjo-estojo-de-maquiagem-7-em-1-am-kt004-azul", destination: "/produto/estojo-de-maquiagem-amor-anjo-am-kt004", statusCode: 301 },
    { source: "/produto/gel-esfoliante-facial-acido-salicilico-dermachem-100g", destination: "/produto/gel-esfoliante-dermachem-enzimatico-pele-oleosa-7908346900707", statusCode: 301 },
    { source: "/produto/sabonete-liquido-facial-acido-salicilico-dermachem", destination: "/produto/sabonete-liquido-facial-dermachem-acido-salicilico-7908346900684", statusCode: 301 }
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

test("immutable caching is restricted to verified catalog image revisions", async () => {
  const rules = await nextConfig.headers!();
  const immutable = rules.filter((rule) => rule.headers.some((header) =>
    header.key.toLowerCase() === "cache-control" && header.value.includes("immutable")));
  assert.deepEqual(immutable.map((rule) => rule.source).sort(), [
    "/assets/rg-20261217/3134-1-1-9a0bfc46b45d.jpg",
    "/assets/rg-20261217/4122-1-1-40254ecfa13b.jpg",
    "/assets/rg-20261217/5081-1-1-3b14f08fd00b.jpg",
    "/assets/rg-20261217/al7001-8fdf17febb42.jpg",
    "/assets/rg-20261217/al7002-1f0370d2beff.jpg",
    "/assets/rg-20261217/al7003-2535f0e64b3a.jpg",
    "/assets/rg-20261217/al7004-78a7d64e2ead.jpg",
    "/assets/rg-20261217/al7005-20116cbf809b.jpg",
    "/assets/rg-20261217/brb-127-138-5314709924c3.jpg",
    "/assets/rg-20261217/cs2160-737928d082ad.jpg",
    "/assets/rg-20261217/cs6614-3d2186e0b2bc.jpg",
    "/assets/rg-20261217/dp2291-010e0de8c394.jpg",
    "/assets/rg-20261217/dp2343-a-fd7de60203fa.jpg",
    "/assets/rg-20261217/dp2343-b-83b331010871.jpg",
    "/assets/rg-20261217/pk1022-3d53d211fe4c.jpg",
    "/assets/rg-20261217/ts5501003-5514e87c09af.jpg",
    "/assets/rg-20261217/yyc-0065-0aab7c81a023.jpg",
    "/catalog/rg-20261216/fz50005-b661065118.jpg",
    "/catalog/rg-20261216/is104-9b18c93b49.png",
    "/catalog/rg-20261216/ln5502038-e8b51d114a.jpg",
    "/catalog/rg-20261216/ln5502039-10520c9847.jpg",
    "/catalog/rg-20261216/ln5502040-7286032824.jpg"
  ]);
  for (const rule of immutable) {
    assert.deepEqual(rule.headers, [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }]);
    const bytes = await readFile(path.join(import.meta.dirname, "public", rule.source.slice(1)));
    const fingerprint = createHash("sha256").update(bytes).digest("hex").slice(0, rule.source.startsWith("/assets/rg-20261217/") ? 12 : 10);
    assert.match(rule.source, new RegExp(`-${fingerprint}\\.(jpg|png)$`));
  }
  assert.equal(nextConfig.images?.minimumCacheTTL, undefined);
});
