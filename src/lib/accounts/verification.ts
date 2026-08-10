"use server";

/**
 * Email verification at creation, and re-verification on email change
 * (approved-scope item 3).
 *
 * "Verified" has no column of its own — see `isEmailVerified` in `./store.ts`
 * — it is derived from "a `verify_email` token for this exact address has
 * been consumed". That is also what makes a changed address automatically
 * unverified again with no extra bookkeeping: the token that was consumed
 * named the *old* address, and the new one has no consumed token yet until
 * `confirmVerificationAction` runs against a token for it.
 *
 * `requestEmailChangeAction` does not touch `users.email` at all — only
 * confirming the token does, inside the transaction that also flips it —
 * so an address typo or an abandoned change never leaves a live, unverified
 * email sitting in the column.
 */

import { eq, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";

import { db } from "@/db/client";
import { users } from "@/db/schema";
import { env } from "@/env";
import { record as recordAudit } from "@/lib/audit/log";
import { getSession } from "@/lib/auth/session";
import { queueEmail } from "@/lib/email/queue";

import { requestEmailChangeSchema, type AccountFormState } from "./schema";
import {
  consumeAccountToken,
  createAccountToken,
  findActiveAccountToken,
  isEmailVerified as isEmailVerifiedInStore,
  isUniqueViolation,
  latestAccountTokenIssuedAt,
  revokeAccountToken,
  revokeActiveAccountTokens,
} from "./store";
import { RESEND_COOLDOWN_MS, VERIFY_TTL_MS } from "./tokens";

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

/** Whether the signed-in user's *current* email has been confirmed. */
export async function isCurrentUserEmailVerified(): Promise<boolean> {
  const context = await getSession();
  if (!context) return false;
  return isEmailVerifiedInStore(context.user.id, context.user.email);
}

async function issueVerification(params: {
  email: string;
  userId: string;
  businessId: string;
  name: string;
  newAddress: boolean;
}): Promise<void> {
  await revokeActiveAccountTokens(params.email, "verify_email");
  const { token, row } = await createAccountToken({
    kind: "verify_email",
    email: params.email,
    ttlMs: VERIFY_TTL_MS,
    userId: params.userId,
  });

  try {
    const delivery = await queueEmail(
      "verification",
      params.email,
      {
        name: params.name,
        verifyUrl: `${env.APP_URL}/verify/${token}`,
        expiresInHours: Math.round(VERIFY_TTL_MS / (60 * 60 * 1000)),
        newAddress: params.newAddress ? params.email : null,
      },
      { businessId: params.businessId, actorId: params.userId, entityType: "users", entityId: params.userId },
    );
    if (delivery.status === "failed") throw new Error(delivery.error ?? "Email delivery failed.");
  } catch (error) {
    await revokeAccountToken(row.id);
    throw error;
  }
}

/* -------------------------------------------------------------------------- */
/* Resend (rate-limited)                                                     */
/* -------------------------------------------------------------------------- */

/** For the signed-in user's own, current, unverified address. */
export async function resendVerificationEmailAction(): Promise<AccountFormState> {
  const context = await getSession();
  if (!context) return { status: "error", message: "Your session has expired. Sign in again." };

  const lastIssued = await latestAccountTokenIssuedAt(context.user.email, "verify_email");
  if (lastIssued && Date.now() - lastIssued.getTime() < RESEND_COOLDOWN_MS) {
    const waitSeconds = Math.ceil((RESEND_COOLDOWN_MS - (Date.now() - lastIssued.getTime())) / 1000);
    return { status: "error", message: `Wait ${waitSeconds}s before requesting another link.` };
  }

  try {
    await issueVerification({
      email: context.user.email,
      userId: context.user.id,
      businessId: context.user.businessId,
      name: context.user.name,
      newAddress: false,
    });
  } catch (error) {
    console.error("Could not resend the verification email.", error);
    return { status: "error", message: "The confirmation email could not be sent. Try again in a moment." };
  }

  return { status: "success", message: "Verification link sent." };
}

/* -------------------------------------------------------------------------- */
/* Email change (re-verification)                                            */
/* -------------------------------------------------------------------------- */

export async function requestEmailChangeAction(
  _previous: AccountFormState,
  formData: FormData,
): Promise<AccountFormState> {
  const context = await getSession();
  if (!context) return { status: "error", message: "Your session has expired. Sign in again." };

  const parsed = requestEmailChangeSchema.safeParse({ newEmail: text(formData, "newEmail") });
  if (!parsed.success) {
    return { status: "error", message: "Enter a valid email address.", fieldErrors: fieldErrorsFrom(parsed.error) };
  }

  const newEmail = parsed.data.newEmail;
  if (newEmail === context.user.email.toLowerCase()) {
    return { status: "error", message: "That is already your email address." };
  }

  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(sql`lower(${users.email}) = ${newEmail}`)
    .limit(1);
  if (existing) {
    return {
      status: "error",
      message: "Someone already has an account with that email address.",
      fieldErrors: { newEmail: "That address is already in use." },
    };
  }

  const lastIssued = await latestAccountTokenIssuedAt(newEmail, "verify_email");
  if (lastIssued && Date.now() - lastIssued.getTime() < RESEND_COOLDOWN_MS) {
    return { status: "error", message: "A confirmation was already sent to that address. Check your inbox." };
  }

  try {
    await issueVerification({
      email: newEmail,
      userId: context.user.id,
      businessId: context.user.businessId,
      name: context.user.name,
      newAddress: true,
    });
  } catch (error) {
    console.error("Could not send the email-change verification message.", error);
    return { status: "error", message: "The confirmation email could not be sent. Try again in a moment." };
  }

  await recordAudit({
    entityType: "users",
    entityId: context.user.id,
    userId: context.user.id,
    action: "updated",
    summary: `Requested a change of email to ${newEmail}; pending confirmation.`,
  });

  return { status: "success", message: `Confirmation link sent to ${newEmail}.` };
}

/* -------------------------------------------------------------------------- */
/* Confirm (public — the token is the credential)                            */
/* -------------------------------------------------------------------------- */

export async function confirmVerificationAction(
  _previous: AccountFormState,
  formData: FormData,
): Promise<AccountFormState> {
  const token = text(formData, "token");
  const verification = await findActiveAccountToken(token, "verify_email");

  if (!verification || !verification.userId) {
    return { status: "error", message: "This link is invalid or has expired. Sign in and request a new one." };
  }

  // Explicit columns, never `select()`'s default `*` — `hashedPassword` has
  // no business leaving `@/lib/auth/store.ts`, which is the one place the
  // codebase trusts to hold one.
  const [user] = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      isActive: users.isActive,
      businessId: users.businessId,
    })
    .from(users)
    .where(eq(users.id, verification.userId))
    .limit(1);
  if (!user || !user.isActive) {
    return { status: "error", message: "This link is invalid or has expired." };
  }

  const isAddressChange = user.email.toLowerCase() !== verification.email.toLowerCase();

  if (isAddressChange) {
    const [collision] = await db
      .select({ id: users.id })
      .from(users)
      .where(sql`lower(${users.email}) = ${verification.email} and ${users.id} <> ${user.id}`)
      .limit(1);
    if (collision) {
      return { status: "error", message: "That address was claimed by another account in the meantime." };
    }

  }

  try {
    const consumed = await db.transaction(async (tx) => {
      if (!(await consumeAccountToken(verification.id, tx))) return false;
      if (isAddressChange) {
        await tx
          .update(users)
          .set({ email: verification.email, updatedAt: new Date() })
          .where(eq(users.id, user.id));
      }
      return true;
    });
    if (!consumed) {
      return { status: "error", message: "This link is invalid or has expired. Sign in and request a new one." };
    }
  } catch (error) {
    // The pre-check above narrows the race but cannot close it — the
    // database's unique index is the real guard.
    if (isUniqueViolation(error)) {
      return { status: "error", message: "That address was claimed by another account in the meantime." };
    }
    throw error;
  }

  if (isAddressChange) {
    await recordAudit({
      entityType: "users",
      entityId: user.id,
      userId: user.id,
      action: "updated",
      summary: `Email changed from ${user.email} to ${verification.email}.`,
      before: { email: user.email },
      after: { email: verification.email },
    });

    try {
      await queueEmail(
        "security_notice",
        user.email,
        {
          name: user.name,
          headline: "Your account email address was changed",
          detail: `Your account's email address was changed to ${verification.email}.`,
          occurredAt: new Date().toISOString(),
        },
        { businessId: user.businessId, actorId: user.id, entityType: "users", entityId: user.id },
      );
    } catch (error) {
      console.error("Could not send the email-change security notice.", error);
    }
  }

  // Confirming here flips what `(app)/layout.tsx`'s gate decides on the very
  // next navigation. Without `refresh()`, the client's cached dynamic data for
  // a route visited before confirmation (e.g. an earlier bounce off
  // `/dashboard` to `/verify-email`) can still be served stale on the
  // "Continue" click that follows — a blank flash while the client
  // reconciles. This marks it stale so that click always refetches live.
  refresh();

  return {
    status: "success",
    message: isAddressChange ? "Email address confirmed and updated." : "Email address confirmed.",
  };
}
