/**
 * Public link tokens (§5 — a client with no account and no session needs a
 * way to view and pay one document).
 *
 * The obvious shape is `sessions`' shape: a random opaque token, its SHA-256
 * stored as a primary key, looked up on every request (`src/lib/auth/tokens.ts`
 * is exactly that pattern). This module does not use it, because there is
 * nowhere to put the row — `src/db/schema.ts` is out of scope for this phase
 * (see the handoff notes: a `public_links` table with `token_hash` /
 * `expires_at` / `revoked_at` columns, one row per minted link, is the shape
 * to add there).
 *
 * Without storage, the token has to carry its own proof instead of pointing at
 * one: it *is* a document id and an optional expiry, HMAC-SHA256-signed so
 * that nobody without the server's key can mint one or edit one that already
 * exists. That is what "hashed at rest" becomes when there is no "at rest" —
 * the secret never leaves the server, and the token is worthless to forge or
 * tamper with even though it is not, itself, a hash of anything stored.
 *
 * ponytail: stateless also means unrevocable — a minted link is good until it
 * expires (or forever, if minted without an expiry) and there is no way to
 * kill one early short of rotating `PUBLIC_LINK_SECRET`, which invalidates
 * every link at once. Add the `public_links` table above (with a `revoked_at`
 * column) if per-link revocation is ever required.
 */

import { createHash, createHmac, timingSafeEqual } from "node:crypto";

import { UUID_PATTERN } from "@/lib/documents/types";

/**
 * Deliberately reads `process.env` directly rather than importing `@/env`:
 * `@/env` throws if `.env.local` was never loaded (true under plain `vitest
 * run`, which does not load dotenv), and this module has to stay importable
 * from a unit test the way `src/lib/auth/tokens.ts` does.
 */
function resolveSecret(): Buffer {
  const explicit = process.env.PUBLIC_LINK_SECRET;
  if (explicit && explicit.trim().length >= 16) return Buffer.from(explicit, "utf8");

  // No dedicated secret configured. Derive one from the two connection
  // strings this deployment already keeps private, so public links work with
  // zero extra setup — nothing is invented or requested here, only reused.
  // Set PUBLIC_LINK_SECRET explicitly to pin a key that survives a database
  // or Redis credential rotation without invalidating every live link.
  const material = `bille-public-link:${process.env.DATABASE_URL ?? ""}:${process.env.REDIS_URL ?? ""}`;
  return createHash("sha256").update(material).digest();
}

let cachedSecret: Buffer | null = null;
function secret(): Buffer {
  if (!cachedSecret) cachedSecret = resolveSecret();
  return cachedSecret;
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

export interface PublicLinkGrant {
  documentId: string;
  /** `null` means the link never expires. */
  expiresAt: Date | null;
}

/**
 * Kept here rather than in `./actions.ts`: a `"use server"` file may only
 * export async functions, so the result shape its action returns lives
 * alongside the token logic instead, the same split
 * `src/lib/documents/schema.ts` (types) / `actions.ts` (functions) already
 * uses.
 */
export type CreatePublicLinkResult =
  | { ok: true; url: string; expiresAt: string | null }
  | { ok: false; message: string };

/** Named choices offered when minting a link — never a free-text number of days. */
export const PUBLIC_LINK_EXPIRY_OPTIONS = [
  { label: "Never expires", days: null },
  { label: "Expires in 7 days", days: 7 },
  { label: "Expires in 30 days", days: 30 },
  { label: "Expires in 90 days", days: 90 },
] as const satisfies readonly { label: string; days: number | null }[];

/**
 * Mints a token for one document. `expiresInDays` of `null`, `undefined`, or
 * anything `<= 0` never expires.
 */
export function signPublicLinkToken(documentId: string, expiresInDays?: number | null): string {
  if (!UUID_PATTERN.test(documentId)) throw new Error("Invalid document id.");

  const exp =
    typeof expiresInDays === "number" && expiresInDays > 0
      ? Math.floor(Date.now() / 1000) + Math.floor(expiresInDays) * 86_400
      : 0;
  const payload = `${documentId}.${exp}`;
  return `${payload}.${sign(payload)}`;
}

// documentId.exp.signature — a 43-character base64url HMAC-SHA256 digest, the
// same shape `looksLikeSessionToken` checks for session tokens.
const TOKEN_SHAPE =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(\d+)\.([A-Za-z0-9_-]{43})$/i;

/**
 * Verifies a token and returns what it grants, or `null` for anything that is
 * not currently a valid, unexpired token: absent, empty, malformed, tampered
 * and expired are all indistinguishable to the caller by design — a public
 * route must never let an attacker tell those apart (§ "leaks nothing").
 */
export function verifyPublicLinkToken(token: string | null | undefined): PublicLinkGrant | null {
  if (typeof token !== "string" || token.length === 0) return null;

  const match = TOKEN_SHAPE.exec(token);
  if (!match) return null;

  const [, documentId, expRaw, signature] = match;
  const payload = `${documentId}.${expRaw}`;
  const expected = sign(payload);

  const given = Buffer.from(signature, "utf8");
  const wanted = Buffer.from(expected, "utf8");
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) return null;

  const exp = Number(expRaw);
  if (exp !== 0 && exp * 1000 < Date.now()) return null;

  return { documentId: documentId.toLowerCase(), expiresAt: exp === 0 ? null : new Date(exp * 1000) };
}
