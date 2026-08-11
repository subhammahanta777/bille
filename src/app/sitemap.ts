import type { MetadataRoute } from "next";

import { env } from "@/env";

/**
 * The public, indexable pages. Authenticated routes are deliberately absent —
 * a sitemap advertises what should be found, and a private surface should not
 * be. Kept static (no database) so it costs nothing to serve.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: env.APP_URL, changeFrequency: "weekly", priority: 1 },
    { url: `${env.APP_URL}/pricing`, changeFrequency: "monthly", priority: 0.8 },
    ...["/terms", "/privacy", "/refunds", "/support"].map((path) => ({
      url: `${env.APP_URL}${path}`,
      changeFrequency: "yearly" as const,
      priority: 0.3,
    })),
  ];
}
