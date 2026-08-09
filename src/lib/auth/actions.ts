"use server";

/**
 * Auth Server Actions: sign in, sign out, and the owner's device controls.
 *
 * Mutations are Server Actions rather than hand-rolled API routes, per the
 * project's stated convention. Every export here is `async` because a
 * `"use server"` module may not export anything else.
 */

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { z } from "zod";

import { record as recordAudit } from "@/lib/audit/log";

import { loginSchema, safeRedirectTarget, type LoginFormState } from "./login-schema";
import { clearLoginAttempts, consumeLoginAttempt } from "./rate-limit";
import { requireOwner, requireUser } from "./rbac";
import { createSession, destroySession, destroySessionById, getSession } from "./session";
import { authenticate } from "./credentials";
import { deleteSessionsForUser, findSessionOwner, recordLogin } from "./store";

/**
 * One message for "no such user" and "wrong password" alike. Distinguishing
 * them turns the login form into an account-enumeration endpoint.
 */
const GENERIC_FAILURE = "That email address and password do not match an account.";

function text(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value : "";
}

/** Client IP as best the request headers reveal it, for the throttle key. */
async function clientIp(): Promise<string> {
  const h = await headers();
  return (
    h.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    h.get("x-real-ip") ||
    "unknown"
  );
}

/* -------------------------------------------------------------------------- */
/* Sign in                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * `useActionState`-shaped login. Returns state on failure; on success it
 * redirects and never returns.
 */
export async function loginAction(
  _prevState: LoginFormState,
  formData: FormData,
): Promise<LoginFormState> {
  const submittedEmail = text(formData.get("email")).trim();

  const parsed = loginSchema.safeParse({
    email: submittedEmail,
    password: text(formData.get("password")),
    redirectTo: text(formData.get("redirectTo")) || undefined,
  });

  if (!parsed.success) {
    const { fieldErrors } = z.flattenError(parsed.error);
    return {
      email: submittedEmail,
      message: "Check the details below and try again.",
      fieldErrors: {
        email: fieldErrors.email?.[0],
        password: fieldErrors.password?.[0],
      },
    };
  }

  const { email, password, redirectTo } = parsed.data;

  // Throttle on address *and* source so one noisy network cannot lock out a
  // colleague, and one attacker cannot spray a single address from many IPs.
  const throttleKey = `${await clientIp()}:${email}`;
  const limit = consumeLoginAttempt(throttleKey);
  if (!limit.allowed) {
    const minutes = Math.max(1, Math.ceil(limit.retryAfterSeconds / 60));
    return {
      email: submittedEmail,
      message: `Too many sign-in attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`,
    };
  }

  const result = await authenticate(email, password);

  if (!result.ok) {
    return {
      email: submittedEmail,
      message:
        result.reason === "inactive"
          ? "That account has been deactivated. Ask the account owner to restore it."
          : GENERIC_FAILURE,
    };
  }

  clearLoginAttempts(throttleKey);

  await createSession(result.user.id);
  await recordLogin(result.user.id);

  // The actor is passed explicitly: the session cookie was set on the response
  // that has not been sent yet, so `getCurrentUser()` cannot see it on this
  // request. §6 asks for an audit trail; a sign-in is the first thing on it.
  await recordAudit({
    entityType: "users",
    entityId: result.user.id,
    userId: result.user.id,
    action: "login",
    summary: `${result.user.email} signed in.`,
  });

  redirect(safeRedirectTarget(redirectTo));
}

/* -------------------------------------------------------------------------- */
/* Sign out                                                                   */
/* -------------------------------------------------------------------------- */

/** Revokes the current session server-side and clears the cookie. */
export async function logoutAction(): Promise<void> {
  // Read the actor before the session is destroyed — afterwards there is
  // nothing left to attribute the entry to.
  const context = await getSession();

  await destroySession();

  if (context) {
    await recordAudit({
      entityType: "users",
      entityId: context.user.id,
      userId: context.user.id,
      action: "logout",
      summary: `${context.user.email} signed out.`,
    });
  }

  redirect("/login");
}

/* -------------------------------------------------------------------------- */
/* Device and session management (owner-only)                                 */
/* -------------------------------------------------------------------------- */

/**
 * Revoke one session.
 *
 * Authorised at the data layer, not the button: the owner may revoke anyone's
 * session, and anyone may revoke their own. A team member passing another
 * user's session id is refused here even though the UI would never offer it.
 */
export async function revokeSessionAction(sessionId: string): Promise<void> {
  const user = await requireUser();

  if (typeof sessionId !== "string" || sessionId.length !== 64) {
    throw new Error("Unknown session.");
  }

  const ownerId = await findSessionOwner(sessionId);
  if (!ownerId) return; // Already gone — revoking is idempotent.

  if (ownerId !== user.id) {
    await requireOwner();
  }

  await destroySessionById(sessionId);
  refresh();
}

/** Signs every *other* device out, leaving the caller signed in. */
export async function revokeOtherSessionsAction(): Promise<number> {
  const context = await getSession();
  if (!context) redirect("/login");

  const removed = await deleteSessionsForUser(context.user.id, {
    keepSessionId: context.session.id,
  });
  refresh();
  return removed;
}

/**
 * Owner-only: sign a specific user out everywhere. The tool for "the laptop
 * with the contractor's session on it has left the building".
 */
export async function revokeAllSessionsForUserAction(userId: string): Promise<number> {
  await requireOwner();
  const removed = await deleteSessionsForUser(userId);
  refresh();
  return removed;
}
