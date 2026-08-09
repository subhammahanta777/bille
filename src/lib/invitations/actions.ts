"use server";

/**
 * Team invitations by email (approved-scope item 2).
 *
 * `createInvitationAction`, `resendInvitationAction` and `revokeInvitationAction`
 * are owner-only at the data layer via `requirePermission("manage_team")` — the
 * same permission `@/lib/team/actions.ts` guards direct member creation with,
 * so an invitation and a directly-created account answer an unauthorised
 * caller identically. `acceptInvitationAction` is deliberately ungated: the
 * token in the link *is* the authorization, exactly like `confirmPasswordResetAction`
 * and `confirmVerificationAction` in `@/lib/accounts`.
 *
 * The token is single-use by construction: `acceptInvitationAction` marks it
 * consumed in the same transaction that creates the account, so replaying a
 * captured link after acceptance finds nothing to accept.
 */

import { redirect } from "next/navigation";
import { sql } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db/client";
import { hashPassword } from "@/db/password";
import { users } from "@/db/schema";
import { env } from "@/env";
import {
  consumeAccountToken,
  createAccountToken,
  findActiveAccountToken,
  findAccountTokenById,
  isUniqueViolation,
  latestAccountTokenIssuedAt,
  markEmailVerified,
  revokeAccountToken,
  revokeActiveAccountTokens,
} from "@/lib/accounts/store";
import { INVITE_TTL_MS, RESEND_COOLDOWN_MS } from "@/lib/accounts/tokens";
import { record as recordAudit } from "@/lib/audit/log";
import { isAuthorizationError, requirePermission, ROLE_LABELS, type AuthUser } from "@/lib/auth";
import { createSession } from "@/lib/auth/session";
import { queueEmail } from "@/lib/email/queue";

import {
  acceptInvitationSchema,
  createInvitationSchema,
  USER_ROLES,
  type AccountFormState,
  type InvitableRole,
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

function isInvitableRole(value: unknown): value is InvitableRole {
  return typeof value === "string" && (USER_ROLES as readonly string[]).includes(value);
}

async function emailInUse(email: string): Promise<boolean> {
  const [row] = await db
    .select({ id: users.id })
    .from(users)
    .where(sql`lower(${users.email}) = ${email}`)
    .limit(1);
  return Boolean(row);
}

async function sendInvitationEmail(params: {
  email: string;
  name: string | null;
  role: InvitableRole;
  inviterName: string;
  message: string | null;
  actorId: string;
  businessId: string;
}): Promise<void> {
  const { token, row } = await createAccountToken({
    kind: "invite",
    email: params.email,
    ttlMs: INVITE_TTL_MS,
    businessId: params.businessId,
    role: params.role,
    name: params.name,
    createdByUserId: params.actorId,
  });

  try {
    const delivery = await queueEmail(
      "invitation",
      params.email,
      {
        name: params.name,
        inviterName: params.inviterName,
        roleLabel: ROLE_LABELS[params.role],
        acceptUrl: `${env.APP_URL}/invite/${token}`,
        expiresInHours: Math.round(INVITE_TTL_MS / (60 * 60 * 1000)),
        message: params.message,
      },
      { businessId: params.businessId, actorId: params.actorId, entityType: "users", entityId: null },
    );
    if (delivery.status === "failed") throw new Error(delivery.error ?? "Email delivery failed.");
  } catch (error) {
    await revokeAccountToken(row.id);
    throw error;
  }
}

/* -------------------------------------------------------------------------- */
/* Owner-facing                                                              */
/* -------------------------------------------------------------------------- */

export async function createInvitationAction(
  _previous: AccountFormState,
  formData: FormData,
): Promise<AccountFormState> {
  let actor: AuthUser;
  try {
    actor = await requirePermission("manage_team");
  } catch (error) {
    if (isAuthorizationError(error)) return { status: "error", message: error.message };
    throw error;
  }

  const parsed = createInvitationSchema.safeParse({
    email: text(formData, "email"),
    name: text(formData, "name"),
    role: text(formData, "role"),
    message: text(formData, "message"),
  });

  if (!parsed.success) {
    return { status: "error", message: "Check the highlighted fields.", fieldErrors: fieldErrorsFrom(parsed.error) };
  }

  const input = parsed.data;

  if (await emailInUse(input.email)) {
    return {
      status: "error",
      message: "Someone already has an account with that email address.",
      fieldErrors: { email: "That address is already in use." },
    };
  }

  // Re-inviting the same address replaces whatever invite is already pending.
  await revokeActiveAccountTokens(input.email, "invite");

  try {
    await sendInvitationEmail({
      email: input.email,
      name: input.name || null,
      role: input.role,
      inviterName: actor.name,
      message: input.message || null,
      actorId: actor.id,
      businessId: actor.businessId,
    });
  } catch (error) {
    console.error("Could not send the invitation email.", error);
    return { status: "error", message: "The invitation could not be sent. Try again in a moment." };
  }

  await recordAudit({
    entityType: "invitations",
    entityId: null,
    userId: actor.id,
    action: "created",
    summary: `Invited ${input.email} as ${ROLE_LABELS[input.role].toLowerCase()}.`,
  });

  return { status: "success", message: `Invitation sent to ${input.email}.` };
}

/** Revoke and re-issue, subject to a cooldown so a misclick cannot mail-bomb an inbox. */
export async function resendInvitationAction(invitationId: string): Promise<void> {
  const actor = await requirePermission("manage_team");

  const invite = await findAccountTokenById(invitationId);
  // A mismatched business_id reads identically to "no longer pending" — an
  // owner must not learn that an id belongs to another business's invitation.
  if (
    !invite ||
    invite.kind !== "invite" ||
    invite.usedAt ||
    invite.revokedAt ||
    invite.businessId !== actor.businessId
  ) {
    throw new Error("That invitation is no longer pending.");
  }

  const lastIssued = await latestAccountTokenIssuedAt(invite.email, "invite");
  if (lastIssued && Date.now() - lastIssued.getTime() < RESEND_COOLDOWN_MS) {
    const waitSeconds = Math.ceil((RESEND_COOLDOWN_MS - (Date.now() - lastIssued.getTime())) / 1000);
    throw new Error(`Wait ${waitSeconds}s before resending this invitation.`);
  }

  if (!isInvitableRole(invite.role)) throw new Error("That invitation's role is no longer valid.");

  await revokeAccountToken(invite.id);

  await sendInvitationEmail({
    email: invite.email,
    name: invite.name,
    role: invite.role,
    inviterName: actor.name,
    message: null,
    actorId: actor.id,
    businessId: actor.businessId,
  });

  await recordAudit({
    entityType: "invitations",
    entityId: null,
    userId: actor.id,
    action: "sent",
    summary: `Invitation to ${invite.email} resent.`,
  });
}

export async function revokeInvitationAction(invitationId: string): Promise<void> {
  const actor = await requirePermission("manage_team");

  const invite = await findAccountTokenById(invitationId);
  // Same "acts like not found" rule as above — an id from another business
  // silently no-ops rather than confirming it exists.
  if (!invite || invite.kind !== "invite" || invite.businessId !== actor.businessId) return;

  await revokeAccountToken(invite.id);

  await recordAudit({
    entityType: "invitations",
    entityId: null,
    userId: actor.id,
    action: "deleted",
    summary: `Invitation to ${invite.email} revoked.`,
  });
}

/* -------------------------------------------------------------------------- */
/* Invitee-facing                                                            */
/* -------------------------------------------------------------------------- */

/**
 * Accept an invitation: create the account, sign it in, consume the token.
 *
 * Clicking the emailed link is itself proof of ownership of the address, so
 * accepting counts as the verification step (approved-scope item 3) — no
 * separate confirmation email is needed on top of it.
 */
export async function acceptInvitationAction(
  _previous: AccountFormState,
  formData: FormData,
): Promise<AccountFormState> {
  const parsed = acceptInvitationSchema.safeParse({
    token: text(formData, "token"),
    password: String(formData.get("password") ?? ""),
    confirmPassword: String(formData.get("confirmPassword") ?? ""),
  });

  if (!parsed.success) {
    return { status: "error", message: "Check the highlighted fields.", fieldErrors: fieldErrorsFrom(parsed.error) };
  }

  const invite = await findActiveAccountToken(parsed.data.token, "invite");
  if (!invite || !isInvitableRole(invite.role) || !invite.businessId) {
    return { status: "error", message: "This invitation link is invalid or has expired. Ask the owner to send a new one." };
  }

  if (await emailInUse(invite.email)) {
    await revokeAccountToken(invite.id);
    return { status: "error", message: "An account already exists for that email address. Sign in instead." };
  }

  const hashedPassword = await hashPassword(parsed.data.password);
  const displayName = invite.name?.trim() || invite.email.split("@")[0] || invite.email;

  let created: { id: string; name: string; email: string } | null;
  try {
    created = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(users)
        .values({
          // The invitation's own business, captured when the owner sent it —
          // never anything the invitee's request could name or choose.
          businessId: invite.businessId as string,
          name: displayName,
          email: invite.email,
          role: invite.role as InvitableRole,
          hashedPassword,
          isActive: true,
        })
        .returning({ id: users.id, name: users.name, email: users.email });

      if (row) {
        if (!(await consumeAccountToken(invite.id, tx))) {
          throw new Error("This invitation link is invalid or has expired.");
        }
        await markEmailVerified(row.id, row.email, tx);
      }
      return row ?? null;
    });
  } catch (error) {
    // The same link opened twice at once (a double-click, or two tabs) can
    // race past the `emailInUse` check above; the database's own unique
    // index is the real guard.
    if (isUniqueViolation(error)) {
      return { status: "error", message: "An account already exists for that email address. Sign in instead." };
    }
    throw error;
  }

  if (!created) {
    return { status: "error", message: "The account could not be created. Try again." };
  }

  await createSession(created.id);

  await recordAudit({
    entityType: "users",
    entityId: created.id,
    userId: created.id,
    action: "created",
    summary: `${created.email} accepted an invitation and joined as ${invite.role}.`,
  });

  redirect("/dashboard");
}
