import { createHash } from "node:crypto";

import bcrypt from "bcryptjs";

/**
 * The one place passwords are hashed and verified.
 *
 * bcrypt (via the pure-JS `bcryptjs`) rather than argon2: argon2 bindings are
 * native, which means a rebuild per platform and an entry in
 * `serverExternalPackages` before Next.js will bundle a route that touches
 * them. bcrypt at cost 12 is the right side of the security/operability trade
 * for a self-hosted app, and the hash string carries its own cost factor so the
 * work factor can be raised later without a migration.
 *
 * The seed script and the auth module MUST both go through these functions —
 * seeded credentials are useless if the two disagree on the algorithm.
 */

export const PASSWORD_HASH_COST = 12;

export const MIN_PASSWORD_LENGTH = 8;

/**
 * Marks a stored hash as "the plaintext was SHA-256'd before bcrypt saw it".
 *
 * bcrypt ignores everything past the first 72 bytes of its input — silently,
 * with no error. Hashing the plaintext straight meant a 90-character password
 * and its bare 72-byte prefix were *the same credential*: anyone who learned
 * the prefix authenticated, and every character the user typed past 72 bought
 * them nothing. Long passphrases and password-manager output are exactly the
 * inputs that cross that line, so the strongest passwords were the ones being
 * quietly cut down.
 *
 * SHA-256 → base64 is 44 bytes whatever the input length, so bcrypt now sees
 * the whole password's entropy and never truncates. The digest is base64, not
 * raw bytes, because a raw digest can contain a NUL and bcrypt treats that as
 * end-of-string — the same truncation bug through a narrower door.
 *
 * The prefix is what makes the migration safe: it is not part of the bcrypt
 * string, so a hash written before this change is still recognisably the old
 * scheme and still verifies. `needsRehash` reports those as stale, and
 * `authenticate` rewrites them on the next successful sign-in — nobody is
 * locked out and no password reset is needed.
 */
const PREHASH_PREFIX = "sha256$";

/** The fixed-width input bcrypt actually hashes. */
function prehash(plaintext: string): string {
  return createHash("sha256").update(plaintext, "utf8").digest("base64");
}

export async function hashPassword(plaintext: string): Promise<string> {
  if (plaintext.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  return PREHASH_PREFIX + (await bcrypt.hash(prehash(plaintext), PASSWORD_HASH_COST));
}

/**
 * Constant-time comparison against a stored hash. Returns false rather than
 * throwing when the stored value is not a bcrypt hash, so a corrupted row
 * cannot turn into a 500 on the login route.
 *
 * Accepts both schemes — see `PREHASH_PREFIX` for why the legacy branch has to
 * stay until the last old hash has been rewritten by a successful login.
 */
export async function verifyPassword(plaintext: string, hash: string): Promise<boolean> {
  try {
    if (hash.startsWith(PREHASH_PREFIX)) {
      return await bcrypt.compare(prehash(plaintext), hash.slice(PREHASH_PREFIX.length));
    }
    return await bcrypt.compare(plaintext, hash);
  } catch {
    return false;
  }
}

/**
 * True when a stored hash should be rewritten on the next successful login —
 * either because it predates the pre-hash scheme above, or because it was
 * written at a weaker bcrypt cost.
 */
export function needsRehash(hash: string): boolean {
  if (!hash.startsWith(PREHASH_PREFIX)) return true;
  const cost = Number.parseInt(hash.slice(PREHASH_PREFIX.length).split("$")[2] ?? "", 10);
  return !Number.isFinite(cost) || cost < PASSWORD_HASH_COST;
}
