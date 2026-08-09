/**
 * API token minting and hashing.
 *
 * Same shape as `src/lib/auth/tokens.ts` (opaque random token, SHA-256 stored,
 * never the plaintext) but a distinct module: session tokens are cookie-bound
 * and short-lived by policy (30 days, sliding), API tokens are bearer
 * credentials an external system stores indefinitely until revoked, and the two
 * should not become the same code path just because the hash function matches.
 *
 * Pure `node:crypto` — no database — so it is safe to import from a Route
 * Handler, a script, or a unit test.
 */

import { createHash, randomBytes } from "node:crypto";

const TOKEN_BYTES = 32;
/** Printed on every token so a leaked secret is recognisable in a log line or a scan. */
export const API_TOKEN_PREFIX = "bille_live_";

/** A fresh bearer token. Shown to the owner exactly once, at creation. */
export function generateApiToken(): string {
  return `${API_TOKEN_PREFIX}${randomBytes(TOKEN_BYTES).toString("base64url")}`;
}

/** The database/file key for a token. Deterministic; never reversible. */
export function hashApiToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** Cheap structural check, rejects obvious junk before a lookup. */
export function looksLikeApiToken(value: string | undefined | null): value is string {
  return typeof value === "string" && value.startsWith(API_TOKEN_PREFIX) && value.length > 20;
}

/** The last 4 characters of the raw token, safe to display next to a token's name. */
export function tokenSuffix(token: string): string {
  return token.slice(-4);
}
