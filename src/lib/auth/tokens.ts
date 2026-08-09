/**
 * Session token minting and hashing.
 *
 * The cookie carries an **opaque random token** and nothing else — no user id,
 * no role, no JWT, no signature to get wrong. Authority lives entirely in the
 * `sessions` row, which means revoking a session is a `DELETE` and takes effect
 * on the next request.
 *
 * What is stored in `sessions.id` is the SHA-256 of the token, not the token
 * itself (the schema comment calls this "the hashed half of the cookie token").
 * A leaked database dump therefore does not hand the attacker a set of live
 * cookies. SHA-256 rather than bcrypt is correct here: the token already has
 * 256 bits of entropy, so there is nothing to brute-force and the lookup has to
 * be a single indexed equality read.
 *
 * Pure `node:crypto` — no database, no `next/headers` — so this module is safe
 * to import from `proxy.ts`, a worker, or a unit test.
 */

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/** 32 bytes = 256 bits of entropy. */
const TOKEN_BYTES = 32;

/** Sessions last 30 days from creation, sliding on use. */
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * How stale `lastUsedAt` may get before a request refreshes it. Without this
 * every navigation would issue an UPDATE just to move a timestamp.
 */
export const SESSION_TOUCH_INTERVAL_MS = 60 * 60 * 1000;

/** The cookie name. Prefixed so it cannot collide with anything else on localhost. */
export const SESSION_COOKIE_NAME = "bille_session";

/** A fresh, unguessable session token. Only ever seen by the browser. */
export function generateSessionToken(): string {
  return randomBytes(TOKEN_BYTES).toString("base64url");
}

/** The database primary key for a token. Deterministic; never reversible. */
export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/**
 * Cheap structural check, used to reject obvious junk before touching the
 * database (a cookie left over from another app, a truncated value, a probe).
 */
export function looksLikeSessionToken(value: string | undefined | null): value is string {
  if (typeof value !== "string") return false;
  // base64url of 32 bytes is 43 characters with no padding.
  return value.length === 43 && /^[A-Za-z0-9_-]+$/.test(value);
}

/** Constant-time string comparison, for comparing two session ids. */
export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/** Expiry instant for a session created (or refreshed) now. */
export function sessionExpiry(from: Date = new Date()): Date {
  return new Date(from.getTime() + SESSION_TTL_MS);
}
