/**
 * Token minting and hashing for the account-lifecycle flows (invitations,
 * email verification, password reset).
 *
 * Same shape as `@/lib/auth/tokens.ts`'s session tokens, deliberately not
 * imported from there: these tokens are a different concern (single-use,
 * short-lived, emailed) and this module has to stay importable from the
 * public accept/verify/reset pages without dragging session semantics along.
 *
 * Opaque + high-entropy + hashed-at-rest is the same call the auth module
 * already made for sessions, for the same reason: 256 bits of randomness has
 * nothing worth signing, and storing only the hash means a database dump does
 * not hand out a set of live links. The one-time-use guarantee comes from the
 * link being consumed by an explicit POST (see the accept/confirm actions),
 * never from a GET that a mail-scanner might fire early.
 */

import { createHash, randomBytes } from "node:crypto";

const TOKEN_BYTES = 32;

/** A fresh, unguessable token. Only ever seen by the browser / email client. */
export function generateAccountToken(): string {
  return randomBytes(TOKEN_BYTES).toString("base64url");
}

/** The database key for a token. Deterministic, never reversible. */
export function hashAccountToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** Cheap structural check before a lookup ever touches the database. */
export function looksLikeAccountToken(value: string | undefined | null): value is string {
  if (typeof value !== "string") return false;
  return value.length === 43 && /^[A-Za-z0-9_-]+$/.test(value);
}

export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
export const VERIFY_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
export const RESET_TTL_MS = 60 * 60 * 1000; // 1 hour

/** How long a caller must wait before another resend of the same kind. */
export const RESEND_COOLDOWN_MS = 60 * 1000; // 1 minute
