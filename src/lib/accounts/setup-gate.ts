/**
 * The setup wizard's gate — pure logic, zero imports, matching
 * `@/lib/auth/permissions.ts`'s own reason for staying pure: a unit test
 * (and, here, the `/setup` page) can reason about it without a database
 * round trip or a `server-only` module in the import graph. See `./setup.ts`
 * for the database-backed half (`requireWizardAccess`) and
 * `./setup-actions.ts` for the transaction that creates each new business.
 *
 * Multi-tenant self-serve signup: unlike the old single-tenant build, the
 * existence of other businesses/users never blocks a new signup — there is
 * no global "any user exists" lock anymore. Per-email uniqueness is still
 * enforced, but at the database (`createOwnerAction`), not here.
 */

export type SetupGate = "create" | "wizard";

/**
 * `currentUser` is whoever the request is authenticated as, or `null`.
 *
 *  - Signed in as an owner → `wizard`: either the owner who just created
 *    their business in step 1, continuing through the rest of the steps, or
 *    an owner revisiting their own business's wizard later. Always scoped to
 *    *their* business via `currentBusinessId()` downstream — never anyone
 *    else's.
 *  - Anything else (signed out, or signed in as a non-owner) → `create`: the
 *    signup form for a brand-new business. Nothing here ever locks account
 *    creation out — that would block a legitimate new business from signing
 *    up just because some other business already exists.
 */
export function resolveSetupGate(currentUser: { role: string } | null): SetupGate {
  return currentUser?.role === "owner" ? "wizard" : "create";
}
