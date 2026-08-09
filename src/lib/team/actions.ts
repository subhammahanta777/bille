"use server";

/**
 * Team management (§3): add and remove team members, assign roles, tune a team
 * member's permissions, and manage passwords.
 *
 * This is where `manage_team` — declared in the permission matrix since the auth
 * module was written, and until now never checked anywhere — becomes real. The
 * matrix makes it ungrantable to anyone but the owner, so every mutation here
 * opens with `requirePermission("manage_team")`, except `changeOwnPasswordAction`,
 * which is any signed-in user changing their own credential.
 *
 * Two invariants are enforced in code because the database cannot express them:
 *
 *  - **The last active owner cannot be demoted, deactivated or deleted.** An
 *    installation with no owner has no way back in through the interface.
 *  - **Nobody may change their own role or deactivate themselves.** Locking
 *    yourself out is not a feature, and it is the classic way an admin console
 *    becomes unusable at the worst moment.
 */

import { refresh } from "next/cache";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db/client";
import { hashPassword } from "@/db/password";
import { users, type UserPermissions } from "@/db/schema";
import {
  getSession,
  isAuthorizationError,
  requirePermission,
  type AuthUser,
} from "@/lib/auth";
import { authenticate, changePassword } from "@/lib/auth/credentials";
import { deleteSessionsForUser } from "@/lib/auth/store";
import { record as recordAudit } from "@/lib/audit/log";
import { markEmailVerified, prepareAccountTokenStore } from "@/lib/accounts/store";

import {
  OVERRIDE_FIELDS,
  changePasswordSchema,
  inviteUserSchema,
  resetMemberPasswordSchema,
  updateMemberSchema,
  type TeamFormState,
} from "./schema";

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

function fieldErrorsFrom(error: z.ZodError): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".");
    if (!(key in errors)) errors[key] = issue.message;
  }
  return errors;
}

function failed(message: string, fieldErrors?: Record<string, string>): TeamFormState {
  return { status: "error", message, fieldErrors };
}

/** Active owners in `businessId` other than `exceptUserId`. */
async function otherActiveOwners(businessId: string, exceptUserId: string): Promise<number> {
  const [row] = await db
    .select({ value: sql<number>`count(*)::int` })
    .from(users)
    .where(
      sql`${users.businessId} = ${businessId} and ${users.role} = 'owner' and ${users.isActive} and ${users.id} <> ${exceptUserId}`,
    );
  return row?.value ?? 0;
}

/* -------------------------------------------------------------------------- */
/* Add a member                                                               */
/* -------------------------------------------------------------------------- */

/**
 * Create an account.
 *
 * The owner sets an initial password and passes it on out of band; there is no
 * email delivery in this build, and inventing a token flow that sends nothing
 * would be worse than a password the owner hands over deliberately. The hash
 * goes through `@/db/password`, the same module the seed and the login path use,
 * so a created account can sign in immediately.
 */
export async function inviteMemberAction(
  _previous: TeamFormState,
  formData: FormData,
): Promise<TeamFormState> {
  let actor: AuthUser;
  try {
    actor = await requirePermission("manage_team");
  } catch (error) {
    if (isAuthorizationError(error)) return failed(error.message);
    throw error;
  }

  const parsed = inviteUserSchema.safeParse({
    name: text(formData, "name"),
    email: text(formData, "email"),
    role: text(formData, "role"),
    password: typeof formData.get("password") === "string" ? formData.get("password") : "",
  });

  if (!parsed.success) {
    return failed("Check the highlighted fields.", fieldErrorsFrom(parsed.error));
  }

  const input = parsed.data;

  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(sql`lower(${users.email}) = ${input.email}`)
    .limit(1);

  if (existing) {
    return failed("Someone already has an account with that email address.", {
      email: "That address is already in use.",
    });
  }

  // Bootstrap outside the transaction: the token table's FK setup acquires a
  // lock on users, which would otherwise wait on the uncommitted insert below.
  await prepareAccountTokenStore();
  const created = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(users)
      .values({
        businessId: actor.businessId,
        name: input.name,
        email: input.email,
        role: input.role,
        hashedPassword: await hashPassword(input.password),
        isActive: true,
      })
      .returning({ id: users.id });
    if (!row) return null;

    // This legacy provisioning path hands the credential over out of band, so
    // it must not strand the new member behind an email flow it never sends.
    await markEmailVerified(row.id, input.email, tx);
    return row;
  });
  if (!created) return failed("The account could not be created. Try again.");

  await recordAudit({
    entityType: "users",
    entityId: created.id,
    userId: actor.id,
    action: "created",
    summary: `${input.email} added as ${input.role.replace("_", " ")}.`,
    after: { email: input.email, role: input.role },
  });

  refresh();
  return {
    status: "success",
    message: `${input.name} can now sign in. Pass the password on to them directly, and ask them to change it.`,
  };
}

/* -------------------------------------------------------------------------- */
/* Edit a member                                                              */
/* -------------------------------------------------------------------------- */

/** Rename, re-role or deactivate a member, and set a team member's overrides. */
export async function updateMemberAction(
  _previous: TeamFormState,
  formData: FormData,
): Promise<TeamFormState> {
  let actor: AuthUser;
  try {
    actor = await requirePermission("manage_team");
  } catch (error) {
    if (isAuthorizationError(error)) return failed(error.message);
    throw error;
  }

  const parsed = updateMemberSchema.safeParse({
    userId: text(formData, "userId"),
    name: text(formData, "name"),
    role: text(formData, "role"),
    isActive: formData.get("isActive") === "on",
  });

  if (!parsed.success) {
    return failed("Check the highlighted fields.", fieldErrorsFrom(parsed.error));
  }

  const input = parsed.data;

  const [target] = await db
    .select()
    .from(users)
    .where(and(eq(users.id, input.userId), eq(users.businessId, actor.businessId)))
    .limit(1);
  if (!target) return failed("That account no longer exists.");

  if (target.id === actor.id && (input.role !== target.role || !input.isActive)) {
    return failed(
      "You cannot change your own role or deactivate your own account. Ask another owner to do it.",
    );
  }

  if (target.role === "owner" && (input.role !== "owner" || !input.isActive)) {
    if ((await otherActiveOwners(actor.businessId, target.id)) === 0) {
      return failed(
        "This is the only active owner. Promote somebody else to owner first, or the account would be left with nobody who can manage it.",
      );
    }
  }

  // Overrides only mean anything for a team member; the owner has everything and
  // the accountant's read-only contract is the point of that role.
  const permissions: UserPermissions | null =
    input.role === "team_member"
      ? Object.fromEntries(
          OVERRIDE_FIELDS.map((field) => [
            field.key,
            formData.get(`permission.${field.key}`) === "on",
          ]),
        )
      : null;

  await db
    .update(users)
    .set({
      name: input.name,
      role: input.role,
      isActive: input.isActive,
      permissions,
      updatedAt: new Date(),
    })
    .where(and(eq(users.id, input.userId), eq(users.businessId, actor.businessId)));

  // A deactivated account must lose its live sessions immediately — otherwise
  // the cookie keeps working until it expires. `lookupSessionByToken` also
  // refuses an inactive user, so this is belt and braces on purpose.
  if (!input.isActive) {
    await deleteSessionsForUser(input.userId);
  }

  await recordAudit({
    entityType: "users",
    entityId: input.userId,
    userId: actor.id,
    action: "updated",
    summary: `${target.email}: role ${input.role}, ${input.isActive ? "active" : "deactivated"}.`,
    before: { role: target.role, isActive: target.isActive },
    after: { role: input.role, isActive: input.isActive },
  });

  refresh();
  return { status: "success", message: "Saved." };
}

/** Remove an account outright. */
export async function removeMemberAction(userId: string): Promise<void> {
  const actor = await requirePermission("manage_team");

  const [target] = await db
    .select()
    .from(users)
    .where(and(eq(users.id, userId), eq(users.businessId, actor.businessId)))
    .limit(1);
  if (!target) return;

  if (target.id === actor.id) {
    throw new Error("You cannot delete your own account.");
  }
  if (target.role === "owner" && (await otherActiveOwners(actor.businessId, target.id)) === 0) {
    throw new Error("This is the only owner. Promote somebody else first.");
  }

  // Sessions cascade with the row; documents and payments keep their history
  // because those foreign keys are `on delete set null`.
  await db
    .delete(users)
    .where(and(eq(users.id, userId), eq(users.businessId, actor.businessId)));

  await recordAudit({
    entityType: "users",
    entityId: userId,
    userId: actor.id,
    action: "deleted",
    summary: `${target.email} removed from the team.`,
  });

  refresh();
}

/* -------------------------------------------------------------------------- */
/* Passwords                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Change your own password.
 *
 * The current password is verified first — a stolen session must not be enough
 * to take an account over permanently. `changePassword` then revokes every other
 * session, which is the entire point of a password change: a cookie captured
 * before the change would otherwise outlive it.
 */
export async function changeOwnPasswordAction(
  _previous: TeamFormState,
  formData: FormData,
): Promise<TeamFormState> {
  const context = await getSession();
  if (!context) return failed("Your session has expired. Sign in again.");

  const parsed = changePasswordSchema.safeParse({
    currentPassword: String(formData.get("currentPassword") ?? ""),
    newPassword: String(formData.get("newPassword") ?? ""),
    confirmPassword: String(formData.get("confirmPassword") ?? ""),
  });

  if (!parsed.success) {
    return failed("Check the highlighted fields.", fieldErrorsFrom(parsed.error));
  }

  const verified = await authenticate(context.user.email, parsed.data.currentPassword);
  if (!verified.ok) {
    return failed("That is not your current password.", {
      currentPassword: "Incorrect password.",
    });
  }

  await changePassword(context.user.id, parsed.data.newPassword, {
    keepSessionId: context.session.id,
  });

  await recordAudit({
    entityType: "users",
    entityId: context.user.id,
    userId: context.user.id,
    action: "updated",
    summary: "Password changed; other sessions signed out.",
  });

  refresh();
  return {
    status: "success",
    message: "Password changed. Every other signed-in device has been signed out.",
  };
}

/**
 * Owner resets somebody else's password (§3's "password management … available
 * to the owner"), signing that person out everywhere.
 */
export async function resetMemberPasswordAction(
  _previous: TeamFormState,
  formData: FormData,
): Promise<TeamFormState> {
  let actor: AuthUser;
  try {
    actor = await requirePermission("manage_team");
  } catch (error) {
    if (isAuthorizationError(error)) return failed(error.message);
    throw error;
  }

  const parsed = resetMemberPasswordSchema.safeParse({
    userId: text(formData, "userId"),
    newPassword: String(formData.get("newPassword") ?? ""),
  });

  if (!parsed.success) {
    return failed("Check the highlighted fields.", fieldErrorsFrom(parsed.error));
  }

  const [target] = await db
    .select({ email: users.email })
    .from(users)
    .where(and(eq(users.id, parsed.data.userId), eq(users.businessId, actor.businessId)))
    .limit(1);
  if (!target) return failed("That account no longer exists.");

  await changePassword(parsed.data.userId, parsed.data.newPassword);

  await recordAudit({
    entityType: "users",
    entityId: parsed.data.userId,
    userId: actor.id,
    action: "updated",
    summary: `Password reset for ${target.email}; all their sessions were signed out.`,
  });

  refresh();
  return {
    status: "success",
    message: `Password reset. ${target.email} has been signed out everywhere — pass the new password on directly.`,
  };
}

/** Sign one account out of every device (§3's device/session control). */
export async function signOutMemberEverywhereAction(userId: string): Promise<number> {
  const actor = await requirePermission("manage_team");

  const [target] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.id, userId), eq(users.businessId, actor.businessId)))
    .limit(1);
  if (!target) return 0;

  const removed = await deleteSessionsForUser(userId);

  await recordAudit({
    entityType: "users",
    entityId: userId,
    userId: actor.id,
    action: "logout",
    summary: `Signed out of ${removed} ${removed === 1 ? "device" : "devices"} by the owner.`,
  });

  refresh();
  return removed;
}
