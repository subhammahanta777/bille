/**
 * Password verification and rotation.
 *
 * Hashing goes through `@/db/password` — the *same* module `src/db/seed.ts`
 * uses — so the seeded owner (`owner@bille.test`) can sign in. If these two
 * ever disagree on algorithm or cost, seeded credentials silently stop working;
 * that is why neither file hashes anything itself.
 *
 * Split out of `./store.ts` so that bcrypt is not pulled into `proxy.ts`, which
 * only needs session lookup.
 */

import { hashPassword, needsRehash, verifyPassword } from "@/db/password";
import { db, type Database, type Transaction } from "@/db/client";

import {
  deleteSessionsForUser,
  findCredentialsByEmail,
  writePasswordHash,
} from "./store";
import type { AuthUser } from "./types";

type Db = Database | Transaction;

/**
 * A bcrypt hash of a value nobody knows, used so an unknown email burns the
 * same ~200ms as a known one. Without it, response time is an oracle for "is
 * this address registered".
 */
let dummyHashPromise: Promise<string> | undefined;
function dummyHash(): Promise<string> {
  dummyHashPromise ??= hashPassword(`no-such-user-${Date.now()}-${Math.random()}`);
  return dummyHashPromise;
}

export type AuthenticateResult =
  | { ok: true; user: AuthUser }
  | { ok: false; reason: "invalid_credentials" | "inactive" };

/**
 * Verify an email/password pair.
 *
 * The failure reasons exist for the caller's own logic and audit trail — the
 * login form deliberately renders one message for `invalid_credentials`
 * whichever half was wrong, so the form cannot be used to enumerate accounts.
 *
 * A hash written at a lower bcrypt cost is transparently upgraded on success,
 * which is what `needsRehash` is for.
 */
export async function authenticate(
  email: string,
  password: string,
  conn: Db = db,
): Promise<AuthenticateResult> {
  const row = await findCredentialsByEmail(email, conn);

  if (!row) {
    await verifyPassword(password, await dummyHash());
    return { ok: false, reason: "invalid_credentials" };
  }

  const { hashedPassword, ...user } = row;

  if (!(await verifyPassword(password, hashedPassword))) {
    return { ok: false, reason: "invalid_credentials" };
  }

  if (!user.isActive) {
    return { ok: false, reason: "inactive" };
  }

  if (needsRehash(hashedPassword)) {
    await writePasswordHash(user.id, await hashPassword(password), conn);
  }

  return { ok: true, user };
}

/**
 * Set a new password and sign the other devices out.
 *
 * Revoking the remaining sessions is the whole point of a password change — a
 * stolen cookie survives a new password otherwise. `keepSessionId` spares the
 * device doing the changing.
 */
export async function changePassword(
  userId: string,
  newPassword: string,
  options: { keepSessionId?: string } = {},
  conn: Db = db,
): Promise<void> {
  await writePasswordHash(userId, await hashPassword(newPassword), conn);
  await deleteSessionsForUser(userId, options, conn);
}

export { hashPassword, verifyPassword, needsRehash } from "@/db/password";
