import "server-only";

/**
 * Role-based access control, enforced at the data-access layer.
 *
 * §6 of the spec requires that "access should be gated by authentication and
 * role-based authorization" — and §3 defines the three roles. The important
 * word is *gated*: hiding a button is a courtesy, not a control. **Every server
 * action and every query helper that reads or writes business data must open
 * with one of the guards below**, so a hand-crafted POST from an accountant's
 * browser fails exactly as hard as the missing button implies it should.
 *
 * The recommended shape:
 *
 * ```ts
 * "use server";
 * export async function deleteInvoice(id: string) {
 *   const user = await requirePermission("delete_document");
 *   // …the caller is now known to be allowed to be here.
 * }
 * ```
 *
 * `can()` and the matrix itself live in `./permissions.ts`, which has no
 * dependencies at all, so a client component or a unit test can reason about
 * permissions without importing a database pool.
 */

import { redirect } from "next/navigation";

import { currentBusinessId, getCurrentUser, getSession } from "./session";
import {
  ROLE_LABELS,
  can,
  hasRole,
  type PermissionAction,
  type PermissionSubject,
  type UserRole,
} from "./permissions";
import type { AuthContext, AuthUser } from "./types";

export {
  PERMISSION_ACTIONS,
  ROLE_LABELS,
  ROLE_MATRIX,
  can,
  canAll,
  hasRole,
  permissionSet,
  type PermissionAction,
  type PermissionSubject,
  type UserRole,
} from "./permissions";
export type { AuthContext, AuthUser, AuthSession } from "./types";

/** Where an unauthenticated caller is sent. */
export const LOGIN_PATH = "/login";

/**
 * Thrown when a *known* user asks for something their role does not allow.
 *
 * Distinct from being signed out: signing in again would not help, so there is
 * nothing to redirect to. Callers that convert exceptions into form state
 * should surface `error.message` — it is written to be shown to a human and
 * never contains record contents.
 */
export class AuthorizationError extends Error {
  readonly status = 403;
  readonly action?: PermissionAction;
  readonly requiredRoles?: readonly UserRole[];

  constructor(
    message: string,
    details: { action?: PermissionAction; requiredRoles?: readonly UserRole[] } = {},
  ) {
    super(message);
    this.name = "AuthorizationError";
    this.action = details.action;
    this.requiredRoles = details.requiredRoles;
  }
}

export function isAuthorizationError(error: unknown): error is AuthorizationError {
  return error instanceof AuthorizationError;
}

/**
 * Thrown when a fetched row belongs to a different tenant than the caller's.
 *
 * Deliberately **not** `AuthorizationError` (403): a 403 confirms the resource
 * exists but is off-limits, which itself leaks that some other business's
 * record is sitting at that id. A cross-tenant lookup must read exactly like a
 * row that was never there — same status, same message a genuine 404 would
 * give — so treat this identically to "not found" wherever it's caught (in the
 * App Router, that usually means calling `notFound()`).
 */
export class ResourceNotFoundError extends Error {
  readonly status = 404;

  constructor(message = "Not found.") {
    super(message);
    this.name = "ResourceNotFoundError";
  }
}

export function isResourceNotFoundError(error: unknown): error is ResourceNotFoundError {
  return error instanceof ResourceNotFoundError;
}

/* -------------------------------------------------------------------------- */
/* Guards                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * The signed-in user, or a redirect to the login page.
 *
 * Uses `redirect()` rather than an exception because "not signed in" has an
 * obvious remedy and every caller would otherwise write the same catch block.
 * `redirect()` works inside Server Actions as well as during render.
 *
 * If you are wrapping a call to this in `try/catch`, re-throw anything you do
 * not recognise — swallowing Next's redirect signal turns a sign-out into a
 * blank page.
 */
export async function requireUser(): Promise<AuthUser> {
  const user = await getCurrentUser();
  if (!user) redirect(LOGIN_PATH);
  return user;
}

/** As `requireUser`, but also hands back the session (for "this device" UI). */
export async function requireAuth(): Promise<AuthContext> {
  const context = await getSession();
  if (!context) redirect(LOGIN_PATH);
  return context;
}

/**
 * Require one of an explicit set of roles.
 *
 * Prefer `requirePermission` where a permission exists — it respects a team
 * member's per-user overrides, whereas a role check cannot. Role checks are the
 * right tool for owner-only surfaces such as team and device management.
 */
export async function requireRole(...roles: UserRole[]): Promise<AuthUser> {
  const user = await requireUser();

  if (!hasRole(user, roles)) {
    const [only] = roles;
    throw new AuthorizationError(
      roles.length === 1 && only
        ? `This action is restricted to the ${ROLE_LABELS[only].toLowerCase()} account.`
        : "Your account does not have permission to do this.",
      { requiredRoles: roles },
    );
  }

  return user;
}

/** Owner-only, spelled out. Team management and device control live behind this. */
export async function requireOwner(): Promise<AuthUser> {
  return requireRole("owner");
}

/**
 * The workhorse guard: require a specific capability.
 * Redirects when signed out, throws `AuthorizationError` when merely not allowed.
 */
export async function requirePermission(action: PermissionAction): Promise<AuthUser> {
  const user = await requireUser();
  authorize(user, action);
  return user;
}

/** Require several capabilities at once. */
export async function requirePermissions(
  ...actions: PermissionAction[]
): Promise<AuthUser> {
  const user = await requireUser();
  for (const action of actions) authorize(user, action);
  return user;
}

/**
 * Synchronous assertion against an already-loaded user — for the inside of a
 * transaction, or a loop over records, where re-reading the session per item
 * would be wasteful.
 */
export function authorize(
  subject: PermissionSubject | null | undefined,
  action: PermissionAction,
): void {
  if (!can(subject, action)) {
    throw new AuthorizationError(DENIAL_MESSAGES[action], { action });
  }
}

/**
 * Messages phrased for a person, not a log line. They say what is not allowed
 * without hinting at what exists behind the wall.
 */
const DENIAL_MESSAGES: Record<PermissionAction, string> = {
  view_document: "You do not have access to this document.",
  create_document: "Your account cannot create documents.",
  edit_document: "Your account cannot edit documents.",
  delete_document: "Your account cannot delete documents.",
  send_document: "Your account cannot send documents.",
  manage_clients: "Your account cannot change the client directory.",
  manage_products: "Your account cannot change the product catalogue.",
  manage_expenses: "Your account cannot record or change expenses.",
  manage_payments: "Your account cannot record payments.",
  view_financials: "Your account cannot view financial reporting.",
  export_data: "Your account cannot export data.",
  manage_settings: "Only the owner can change these settings.",
  manage_tax_settings: "Only the owner can change tax settings.",
  manage_payment_settings: "Only the owner can change payment settings.",
  manage_branding: "Your account cannot change branding and themes.",
  manage_team: "Only the owner can manage the team.",
};

/**
 * Non-throwing capability check for the current request, for deciding whether
 * to render a control. Always pair it with a guard in the action it triggers.
 */
export async function currentUserCan(action: PermissionAction): Promise<boolean> {
  return can(await getCurrentUser(), action);
}

/**
 * The resource-level tenant check, orthogonal to role/permission checks above.
 *
 * Call this after fetching *any* row by id and before returning or mutating
 * it: `const client = await findClient(id); await
 * assertOwnedByCurrentBusiness(client.businessId);`. It throws
 * `ResourceNotFoundError` (404-shaped) — never `AuthorizationError` (403) —
 * because confirming a row exists for a business the caller isn't in is
 * itself a leak; a wrong-tenant id must look exactly like a nonexistent one,
 * to both a signed-out prober and a legitimately signed-in user of another
 * business.
 *
 * Backed by the same cached `getSession()` as `currentBusinessId()`, so
 * calling it in a loop over many fetched rows costs one lookup, not one per
 * row.
 */
export async function assertOwnedByCurrentBusiness(resourceBusinessId: string): Promise<void> {
  const businessId = await currentBusinessId();
  if (!businessId || businessId !== resourceBusinessId) {
    throw new ResourceNotFoundError();
  }
}
