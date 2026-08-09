/**
 * The setup wizard's database-backed reads.
 *
 * `resolveSetupGate` itself lives in `./setup-gate.ts`, kept pure and
 * import-free so a unit test — and this module — can both depend on it
 * without either pulling `next/navigation` into a test or a database
 * connection into logic that does not need one.
 */

import { redirect } from "next/navigation";

import type { AuthUser } from "@/lib/auth";
import { getCurrentUser } from "@/lib/auth/session";

import { resolveSetupGate } from "./setup-gate";

export { resolveSetupGate, type SetupGate } from "./setup-gate";

/**
 * Guard for every step-2-and-later page: only a signed-in owner may be on
 * these pages, walking through *their own* business's wizard (steps 2+ scope
 * every read/write to `currentUser.businessId`, never to a business id from
 * the URL or form). Anyone else — signed out, or signed in as a non-owner —
 * is sent back to `/setup`, which renders the create-a-business form for
 * their actual state.
 */
export async function requireWizardAccess(): Promise<AuthUser> {
  const currentUser = await getCurrentUser();
  if (resolveSetupGate(currentUser) !== "wizard" || !currentUser) {
    redirect("/setup");
  }
  return currentUser;
}
