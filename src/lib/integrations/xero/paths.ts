import "server-only";

import path from "node:path";

import { secretsDir } from "@/lib/api/secrets";

/**
 * Every path below is keyed by `businessId` so each business's Xero
 * connection is its own file — never shared, never overwritten by another
 * business's connect/disconnect. `businessId` is always a uuid sourced from
 * the authenticated session (`user.businessId`), never taken from a request
 * body or URL, so it is safe to interpolate into a filename.
 */

/** Owner-entered Client ID / Client Secret for the Xero OAuth app. */
export function xeroCredentialsPath(businessId: string): string {
  return path.join(secretsDir(), `xero-credentials-${businessId}.json`);
}

/** The current OAuth token set (access + refresh token) and connected tenant. */
export function xeroTokenPath(businessId: string): string {
  return path.join(secretsDir(), `xero-tokens-${businessId}.json`);
}

/** Per-document sync state and the client-to-contact id mapping. Not secret; not encrypted. */
export function xeroSyncStatePath(businessId: string): string {
  return path.join(secretsDir(), `xero-sync-${businessId}.json`);
}
