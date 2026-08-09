/**
 * The first-run setup wizard's database-backed reads (approved-scope item 1).
 *
 * `resolveSetupGate` itself now lives in `./setup-gate.ts`, kept pure and
 * import-free so a unit test — and this module — can both depend on it
 * without either pulling `next/navigation` into a test or a database
 * connection into logic that does not need one.
 */

import { redirect } from "next/navigation";

import { db } from "@/db/client";
import { users } from "@/db/schema";
import type { AuthUser } from "@/lib/auth";
import { getCurrentUser } from "@/lib/auth/session";

import { resolveSetupGate } from "./setup-gate";

export { resolveSetupGate, type SetupGate } from "./setup-gate";

/** Whether any account exists yet — the entire basis of the lock. */
export async function hasAnyUser(): Promise<boolean> {
  const [row] = await db.select({ id: users.id }).from(users).limit(1);
  return Boolean(row);
}

/**
 * Guard for every step-2-and-later page: only the owner who just walked
 * through step 1 (or any owner, later) may be on these pages. Anyone else —
 * signed out, or a fresh install with no owner yet — is sent back to `/setup`,
 * which renders the right thing for their actual state (the create-owner form
 * or the locked message).
 */
export async function requireWizardAccess(): Promise<AuthUser> {
  const [anyUserExists, currentUser] = await Promise.all([hasAnyUser(), getCurrentUser()]);
  if (resolveSetupGate(anyUserExists, currentUser) !== "wizard" || !currentUser) {
    redirect("/setup");
  }
  return currentUser;
}
