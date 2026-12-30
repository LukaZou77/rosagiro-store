import type { NextConfig } from "next";
import { retiredProductRoutes } from "./lib/catalog-redirects";

import { assertReleaseBuild } from "./lib/jt-release-config";

assertReleaseBuild(process.env);

if (process.env.NEXT_PUBLIC_RG_FREIGHT_COPY === "combined-local" ||
    process.env.NEXT_PUBLIC_RG_STAGE7_TRIAL || process.env.NEXT_PUBLIC_RG_QUICK_LOCAL ||
    process.env.RG_JT_CHECKOUT_LOCAL || process.env.RG_STAGE7_PRIVATE) {
  throw Error("Rehearsal settings are not supported in the release package.");
}

const isDevelopment = process.env.NODE_ENV === "development";

const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'self'",
  "form-action 'self'",
  [
    "img-src",
    "'self'",
    "data:",
    "blob:",
    "https://*.public.blob.vercel-storage.com",
    "https://rosagiro.com.br",
    "https://www.rosagiro.com.br",
    "https://www.googletagmanager.com",
    "https://www.google-analytics.com",
    "https://google.com",
    "https://www.google.com",
    "https://www.google.com.br",
    "https://www.googleadservices.com",
    "https://pagead2.googlesyndication.com",
    "https://googleads.g.doubleclick.net"
  ].join(" "),
  "font-src 'self' data:",
  "style-src 'self' 'unsafe-inline'",
  [
    "script-src",
    "'self'",
    "'unsafe-inline'",
    ...(isDevelopment ? ["'unsafe-eval'"] : []),
    "https://www.googletagmanager.com",
    "https://www.googleadservices.com",
    "https://www.google.com",
    "https://pagead2.googlesyndication.com",
    "https://googleads.g.doubleclick.net",
    "https://*.mercadopago.com",
    "https://*.mercadolivre.com"
  ].join(" "),
  [
    "connect-src",
    "'self'",
    "https://www.google-analytics.com",
    "https://*.google-analytics.com",
    "https://www.googletagmanager.com",
    "https://google.com",
    "https://www.google.com",
    "https://www.google.com.br",
    "https://www.googleadservices.com",
    "https://pagead2.googlesyndication.com",
    "https://ad.doubleclick.net",
    "https://stats.g.doubleclick.net",
    "https://googleads.g.doubleclick.net",
    "https://*.public.blob.vercel-storage.com",
    "https://*.mercadopago.com",
    "https://*.mercadolivre.com",
    "https://api.mercadopago.com",
    "https://viacep.com.br"
  ].join(" "),
  [
    "frame-src",
    "'self'",
    "https://www.googletagmanager.com",
    "https://td.doubleclick.net",
    "https://*.mercadopago.com",
    "https://*.mercadolivre.com"
  ].join(" "),
  "upgrade-insecure-requests"
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()"
  },
  { key: "X-DNS-Prefetch-Control", value: "on" }
];

const nonIndexablePageHeaders = [
  { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
  { key: "Cache-Control", value: "no-store, max-age=0" }
];

const nextConfig: NextConfig = {
  output: "standalone",
  devIndicators: false,
  env: {
    NEXT_PUBLIC_GA4_MEASUREMENT_ID: process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID ||
      (process.env.VERCEL_ENV === "production" ? "G-XHSC1B250B" : "")
  },
  images: {
    formats: ["image/avif", "image/webp"],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**.public.blob.vercel-storage.com"
      },
      {
        protocol: "https",
        hostname: "rosagiro.com.br"
      },
      {
        protocol: "https",
        hostname: "www.rosagiro.com.br"
      }
    ]
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "36mb"
    }
  },
  async redirects() {
    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: "www.rosagiro.com.br" }],
        destination: "https://rosagiro.com.br/:path*",
        permanent: true
        },
        ...retiredProductRoutes.map(({ from, to }) => ({
          source: `/produto/${from}`,
          destination: `/produto/${to}`,
          statusCode: 301 as const
        }))
      ];
  },
  async headers() {
    return [
      // Only these verified content-addressed assets may keep an immutable URL.
      ...[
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
      ].map((source) => ({
        source,
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }]
      })),
      {
        source: "/:path*",
        headers: securityHeaders
      },
      {
        source: "/admin/:path*",
        headers: nonIndexablePageHeaders
      },
      {
        source: "/api/:path*",
        headers: nonIndexablePageHeaders
      },
      {
        source: "/carrinho",
        headers: nonIndexablePageHeaders
      },
      {
        source: "/checkout",
        headers: nonIndexablePageHeaders
      },
      {
        source: "/pedido/:path*",
        headers: nonIndexablePageHeaders
      },
      {
        source: "/pagamento-simulado/:path*",
        headers: nonIndexablePageHeaders
      }
    ];
  }
};

export default nextConfig;
