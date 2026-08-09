/**
 * The first-run setup wizard's permanent-lock rule — pure logic, zero
 * imports, matching `@/lib/auth/permissions.ts`'s own reason for staying
 * pure: a unit test (and, here, the `/setup` page) can reason about it
 * without a database round trip or a `server-only` module in the import
 * graph. See `./setup.ts` for the database-backed half (`hasAnyUser`,
 * `requireWizardAccess`) and `./setup-actions.ts` for the transaction that
 * actually enforces the lock.
 */

export type SetupGate = "create" | "wizard" | "locked";

/**
 * `currentUser` is whoever the request is authenticated as, or `null`.
 *
 *  - No user in the database yet → `create`, regardless of who is asking:
 *    there is nobody to be signed in as anyway.
 *  - A user exists and the caller is signed in as an owner → `wizard`, so the
 *    owner who just created the account (or any owner, later) can still walk
 *    through the rest of the steps or revisit them. This never re-opens
 *    account creation.
 *  - Anything else (signed out, or signed in as a non-owner) → `locked`. A
 *    stranger on the network gets a dead end, not a form.
 */
export function resolveSetupGate(
  anyUserExists: boolean,
  currentUser: { role: string } | null,
): SetupGate {
  if (!anyUserExists) return "create";
  if (currentUser?.role === "owner") return "wizard";
  return "locked";
}
