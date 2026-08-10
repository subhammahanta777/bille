import type { MetadataRoute } from "next";

import { env } from "@/env";

/**
 * Let crawlers index the public front — the builder and the pricing page are a
 * durable organic channel for "free invoice maker, no signup" — while keeping
 * every authenticated and machine surface out of the index. `/setup` is
 * excluded too: it is public but it is a funnel step, not a page anyone should
 * land on cold from search.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/dashboard", "/settings", "/api/", "/setup", "/documents", "/invoices", "/pay/"],
    },
    sitemap: `${env.APP_URL}/sitemap.xml`,
  };
}
