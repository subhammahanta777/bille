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

export async function hashPassword(plaintext: string): Promise<string> {
  if (plaintext.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  return bcrypt.hash(plaintext, PASSWORD_HASH_COST);
}

/**
 * Constant-time comparison against a stored hash. Returns false rather than
 * throwing when the stored value is not a bcrypt hash, so a corrupted row
 * cannot turn into a 500 on the login route.
 */
export async function verifyPassword(plaintext: string, hash: string): Promise<boolean> {
  try {
    return await bcrypt.compare(plaintext, hash);
  } catch {
    return false;
  }
}

/** True when a stored hash was made with a weaker cost and should be re-hashed on next login. */
export function needsRehash(hash: string): boolean {
  const cost = Number.parseInt(hash.split("$")[2] ?? "", 10);
  return !Number.isFinite(cost) || cost < PASSWORD_HASH_COST;
}
