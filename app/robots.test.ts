import assert from "node:assert/strict";
import test from "node:test";
import robots from "@/app/robots";
import {
  isBlockedCrawler,
  ROBOTS_ALLOWED_CRAWLER_USER_AGENTS,
  ROBOTS_BLOCKED_CRAWLER_USER_AGENTS,
  ROBOTS_PRIVATE_PATHS
} from "@/lib/crawler-policy";

function userAgents(value: string | string[] | undefined) {
  assert.ok(value);
  return Array.isArray(value) ? value : [value];
}

test("only bulk Meta crawlers are asked to skip redundant image variants", () => {
  const result = robots();
  const rules = Array.isArray(result.rules) ? result.rules : [result.rules];
  const scoped = rules.filter((rule) => JSON.stringify(rule.disallow).includes("/_next/image"));
  assert.equal(scoped.length, 1);
  assert.deepEqual(scoped[0].userAgent, ["meta-webindexer", "meta-externalagent"]);
  assert.equal(scoped[0].allow, "/");
  assert.ok(Array.isArray(scoped[0].disallow));
  assert.deepEqual(scoped[0].disallow, [
    ...ROBOTS_PRIVATE_PATHS,
    ...[32, 48, 64, 96, 128, 384, 750, 828, 1200, 1920, 2048].map(w => `/_next/image?url=*&w=${w}&q=`)
  ]);
  for (const ua of ["Googlebot", "Googlebot-Image", "Bingbot", "AdsBot-Google", "meta-externalads", "facebookexternalhit", "Facebot", "WhatsApp", "meta-externalfetcher", "meta-webindexer", "meta-externalagent"]) {
    assert.equal(isBlockedCrawler(ua + "/1.1"), false, ua);
    if (!["meta-webindexer", "meta-externalagent"].includes(ua)) {
      const match = rules.find((rule) => userAgents(rule.userAgent).includes(ua)) ?? rules.find((rule) => rule.userAgent === "*");
      assert.equal(match?.allow, "/");
      assert.deepEqual(match?.disallow, [...ROBOTS_PRIVATE_PATHS], ua);
    }
  }
  assert.match(String(result.sitemap), /\/sitemap\.xml$/);
});

test("publishes disjoint allow and block crawler groups", () => {
  const result = robots();
  const rules = Array.isArray(result.rules) ? result.rules : [result.rules];
  const allowedRule = rules.find((rule) =>
    userAgents(rule.userAgent).includes(ROBOTS_ALLOWED_CRAWLER_USER_AGENTS[0])
  );
  const blockedRule = rules.find((rule) =>
    userAgents(rule.userAgent).includes(ROBOTS_BLOCKED_CRAWLER_USER_AGENTS[0])
  );

  assert.ok(allowedRule);
  assert.ok(blockedRule);
  assert.deepEqual(userAgents(allowedRule.userAgent), [...ROBOTS_ALLOWED_CRAWLER_USER_AGENTS]);
  assert.deepEqual(userAgents(blockedRule.userAgent), [...ROBOTS_BLOCKED_CRAWLER_USER_AGENTS]);

  const allowed = new Set(userAgents(allowedRule.userAgent).map((value) => value.toLowerCase()));
  for (const blockedUserAgent of userAgents(blockedRule.userAgent)) {
    assert.equal(allowed.has(blockedUserAgent.toLowerCase()), false, blockedUserAgent);
  }
});

test("keeps private paths disallowed for allowed crawlers and the default rule", () => {
  const result = robots();
  const rules = Array.isArray(result.rules) ? result.rules : [result.rules];
  const allowedRule = rules.find((rule) =>
    userAgents(rule.userAgent).includes(ROBOTS_ALLOWED_CRAWLER_USER_AGENTS[0])
  );
  const defaultRule = rules.find((rule) => rule.userAgent === "*");

  assert.ok(allowedRule);
  assert.ok(defaultRule);
  assert.equal(allowedRule.allow, "/");
  assert.equal(defaultRule.allow, "/");
  assert.deepEqual(allowedRule.disallow, [...ROBOTS_PRIVATE_PATHS]);
  assert.deepEqual(defaultRule.disallow, [...ROBOTS_PRIVATE_PATHS]);
});

test("keeps blocked crawlers fully disallowed and Perplexity available for search", () => {
  const result = robots();
  const rules = Array.isArray(result.rules) ? result.rules : [result.rules];
  const blockedRule = rules.find((rule) =>
    userAgents(rule.userAgent).includes(ROBOTS_BLOCKED_CRAWLER_USER_AGENTS[0])
  );
  const allowedRule = rules.find((rule) =>
    userAgents(rule.userAgent).includes("PerplexityBot")
  );

  assert.ok(blockedRule);
  assert.ok(allowedRule);
  assert.equal(blockedRule.disallow, "/");
  assert.equal(userAgents(blockedRule.userAgent).includes("PerplexityBot"), false);
  assert.equal(userAgents(allowedRule.userAgent).includes("Perplexity-User"), true);
});
