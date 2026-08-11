import "server-only";

/**
 * `EmailBrand` — what a template renders around — resolved from the `settings`
 * row and the environment. Pure mapping, no I/O of its own: callers already
 * have the settings row from a query, and `env.APP_URL` is validated once at
 * boot by `src/env.ts`.
 */

import { env } from "@/env";
import type { Settings } from "@/db/schema";

import { addressLinesFrom } from "./config";
import type { EmailBrand } from "./types";

export function resolveBrand(settings: Settings | null): EmailBrand {
  return {
    businessName: settings?.businessName?.trim() || "Finvoyce",
    appUrl: env.APP_URL.replace(/\/+$/, ""),
    supportEmail: settings?.contactEmail?.trim() || null,
    websiteUrl: settings?.website?.trim() || null,
    addressLines: addressLinesFrom(settings),
  };
}
