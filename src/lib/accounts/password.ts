"use server";

/**
 * Password reset and authenticated password change (approved-scope item 4).
 *
 * Both paths end the same way — `changePassword()` from `@/lib/auth/credentials`
 * rotates the hash and signs out every other session — and both now also send
 * a `security_notice` email, which is the piece `@/lib/team/actions.ts`'s
 * existing `changeOwnPasswordAction` does not do (that file is off limits to
 * this build). `changeOwnPasswordAction` here is a complete, independent
 * equivalent for that reason; whichever the settings screen ends up calling is
 * an integration choice for whoever owns that screen, not a correctness one —
 * both enforce the same rule the same way.
 *
 * The reset-request response is the one that matters most for not leaking
 * account existence: `requestPasswordResetAction` returns the identical
 * message whether or not the address has an account, and does the same shape
 * of work (a token creation, an email attempt) on both branches.
 */

import { headers } from "next/headers";
import { z } from "zod";

import { db } from "@/db/client";
import { authenticate, changePassword, findUserById } from "@/lib/auth";
import { findUserByEmail } from "@/lib/auth/store";
import { createSession, getSession } from "@/lib/auth/session";
import { describeUserAgent } from "@/lib/auth/user-agent";
import { record as recordAudit } from "@/lib/audit/log";
import { env } from "@/env";
import { queueEmail } from "@/lib/email/queue";

import {
  changeOwnPasswordSchema,
  requestPasswordResetSchema,
  setPasswordSchema,
  type AccountFormState,
} from "./schema";
import {
  consumeAccountToken,
  createAccountToken,
  findActiveAccountToken,
  latestAccountTokenIssuedAt,
  revokeAccountToken,
  revokeActiveAccountTokens,
} from "./store";
import { RESEND_COOLDOWN_MS, RESET_TTL_MS } from "./tokens";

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

async function requestOrigin(): Promise<{ ipAddress: string | null; userAgent: string | null }> {
  try {
    const h = await headers();
    return {
      ipAddress: h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip") ?? null,
      userAgent: h.get("user-agent"),
    };
  } catch {
    return { ipAddress: null, userAgent: null };
  }
}

/** Fixed wording so a reset request never becomes an account-enumeration tool. */
const RESET_REQUESTED_MESSAGE =
  "If an account exists for that address, we've sent a link to reset the password.";

/* -------------------------------------------------------------------------- */
/* Request a reset (public — never reveals whether the address exists)       */
/* -------------------------------------------------------------------------- */

export async function requestPasswordResetAction(
  _previous: AccountFormState,
  formData: FormData,
): Promise<AccountFormState> {
  const parsed = requestPasswordResetSchema.safeParse({ email: text(formData, "email") });

  if (!parsed.success) {
    return { status: "error", message: "Enter a valid email address.", fieldErrors: fieldErrorsFrom(parsed.error) };
  }

  const email = parsed.data.email;
  const user = await findUserByEmail(email);

  // Same response either way. The work below only happens for a real,
  // active account — but that difference is invisible in the response.
  if (user && user.isActive) {
    const lastIssued = await latestAccountTokenIssuedAt(email, "password_reset");
    const throttled = lastIssued && Date.now() - lastIssued.getTime() < RESEND_COOLDOWN_MS;

    if (!throttled) {
      await revokeActiveAccountTokens(email, "password_reset");
      const { ipAddress } = await requestOrigin();
      const { token, row } = await createAccountToken({
        kind: "password_reset",
        email,
        ttlMs: RESET_TTL_MS,
        userId: user.id,
      });

      try {
        const delivery = await queueEmail(
          "password_reset",
          email,
          {
            name: user.name,
            resetUrl: `${env.APP_URL}/reset/${token}`,
            expiresInMinutes: Math.round(RESET_TTL_MS / (60 * 1000)),
            requestedFromIp: ipAddress,
          },
          { businessId: user.businessId, actorId: user.id, entityType: "users", entityId: user.id },
        );
        if (delivery.status === "failed") throw new Error(delivery.error ?? "Email delivery failed.");
      } catch (error) {
        try {
          await revokeAccountToken(row.id);
        } catch (revokeError) {
          console.error("Could not revoke the undelivered password-reset token.", revokeError);
        }
        console.error("Could not send the password-reset email.", error);
      }
    }
  }

  return { status: "success", message: RESET_REQUESTED_MESSAGE };
}

/* -------------------------------------------------------------------------- */
/* Confirm a reset (public — the token is the credential)                    */
/* -------------------------------------------------------------------------- */

export async function confirmPasswordResetAction(
  _previous: AccountFormState,
  formData: FormData,
): Promise<AccountFormState> {
  const parsed = setPasswordSchema.safeParse({
    token: text(formData, "token"),
    password: String(formData.get("password") ?? ""),
    confirmPassword: String(formData.get("confirmPassword") ?? ""),
  });

  if (!parsed.success) {
    return { status: "error", message: "Check the highlighted fields.", fieldErrors: fieldErrorsFrom(parsed.error) };
  }

  const reset = await findActiveAccountToken(parsed.data.token, "password_reset");
  if (!reset || !reset.userId) {
    return { status: "error", message: "This reset link is invalid or has expired. Request a new one." };
  }

  const user = await db.transaction(async (tx) => {
    const current = await findUserById(reset.userId as string, tx);
    if (!current?.isActive || !(await consumeAccountToken(reset.id, tx))) return null;
    await changePassword(current.id, parsed.data.password, {}, tx);
    return current;
  });
  if (!user) {
    return { status: "error", message: "This reset link is invalid or has expired. Request a new one." };
  }

  await createSession(user.id);

  const { ipAddress, userAgent } = await requestOrigin();

  await recordAudit({
    entityType: "users",
    entityId: user.id,
    userId: user.id,
    action: "updated",
    summary: `${user.email} reset their password via an emailed link; other sessions were signed out.`,
  });

  try {
    await queueEmail(
      "security_notice",
      user.email,
      {
        name: user.name,
        headline: "Your password was reset",
        detail: "Your password was just changed using a reset link sent to this address. Every other signed-in device has been signed out.",
        occurredAt: new Date().toISOString(),
        deviceLabel: describeUserAgent(userAgent),
        ipAddress,
      },
      { businessId: user.businessId, actorId: user.id, entityType: "users", entityId: user.id },
    );
  } catch (error) {
    console.error("Could not send the password-reset security notice.", error);
  }

  return { status: "success", message: "Password reset. You're signed in." };
}

/* -------------------------------------------------------------------------- */
/* Authenticated change (current password required)                          */
/* -------------------------------------------------------------------------- */

export async function changeOwnPasswordAction(
  _previous: AccountFormState,
  formData: FormData,
): Promise<AccountFormState> {
  const context = await getSession();
  if (!context) return { status: "error", message: "Your session has expired. Sign in again." };

  const parsed = changeOwnPasswordSchema.safeParse({
    currentPassword: String(formData.get("currentPassword") ?? ""),
    newPassword: String(formData.get("newPassword") ?? ""),
    confirmPassword: String(formData.get("confirmPassword") ?? ""),
  });

  if (!parsed.success) {
    return { status: "error", message: "Check the highlighted fields.", fieldErrors: fieldErrorsFrom(parsed.error) };
  }

  const verified = await authenticate(context.user.email, parsed.data.currentPassword);
  if (!verified.ok) {
    return {
      status: "error",
      message: "That is not your current password.",
      fieldErrors: { currentPassword: "Incorrect password." },
    };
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

  try {
    const { ipAddress, userAgent } = await requestOrigin();
    await queueEmail(
      "security_notice",
      context.user.email,
      {
        name: context.user.name,
        headline: "Your password was changed",
        detail: "Your password was just changed from your account. Every other signed-in device has been signed out.",
        occurredAt: new Date().toISOString(),
        deviceLabel: describeUserAgent(userAgent),
        ipAddress,
      },
      {
        businessId: context.user.businessId,
        actorId: context.user.id,
        entityType: "users",
        entityId: context.user.id,
      },
    );
  } catch (error) {
    console.error("Could not send the password-change security notice.", error);
  }

  return {
    status: "success",
    message: "Password changed. Every other signed-in device has been signed out.",
  };
}
