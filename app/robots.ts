import type { MetadataRoute } from "next";
import {
  ROBOTS_ALLOWED_CRAWLER_USER_AGENTS,
  ROBOTS_BLOCKED_CRAWLER_USER_AGENTS,
  ROBOTS_PRIVATE_PATHS
} from "@/lib/crawler-policy";
import { siteUrl } from "@/lib/site-config";

// Limit redundant optimizer widths for the two bulk crawlers only. Keep
// 256/640/1080 and the main image fallback (3840), all originals and OG assets.
// This is a crawl preference, never an HTTP block or a change to the ad bot.
const redundantImageVariants = [32, 48, 64, 96, 128, 384, 750, 828, 1200, 1920, 2048]
  .map((width) => `/_next/image?url=*&w=${width}&q=`);

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: [...ROBOTS_ALLOWED_CRAWLER_USER_AGENTS],
        allow: "/",
        disallow: [...ROBOTS_PRIVATE_PATHS]
      },
      {
        userAgent: [...ROBOTS_BLOCKED_CRAWLER_USER_AGENTS],
        disallow: "/"
      },
      {
        userAgent: ["meta-webindexer", "meta-externalagent"],
        allow: "/",
        disallow: [...ROBOTS_PRIVATE_PATHS, ...redundantImageVariants]
      },
      {
        userAgent: "*",
        allow: "/",
        disallow: [...ROBOTS_PRIVATE_PATHS]
      }
    ],
    sitemap: siteUrl("/sitemap.xml")
  };
}
