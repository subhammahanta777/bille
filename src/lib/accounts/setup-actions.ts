"use server";

/**
 * Business + owner creation — the one mutation `/setup` performs before the
 * account it is configuring even exists, so it cannot go through
 * `requirePermission` like everything else in this codebase. Its guard is the
 * database's own unique index on `lower(users.email)` (see `users_email_unique`
 * in `@/db/schema`), caught below via `isUniqueViolation`. See `./setup.ts`
 * for the pure gate this pairs with.
 */

import { z } from "zod";

import { db } from "@/db/client";
import { hashPassword } from "@/db/password";
import { env } from "@/env";
import { record as recordAudit } from "@/lib/audit/log";
import { authenticate } from "@/lib/auth/credentials";
import {
  clearLoginAttempts,
  consumeLoginAttempt,
  consumeSignupAttempt,
  requesterIp,
} from "@/lib/auth/rate-limit";
import { createSession } from "@/lib/auth/session";
import { recordLogin } from "@/lib/auth/store";
import { queueEmail } from "@/lib/email/queue";

import { createOwnerRecord } from "./create-owner";
import { createOwnerSchema, type AccountFormState } from "./schema";
import {
  createAccountToken,
  isUniqueViolation,
  prepareAccountTokenStore,
  revokeAccountToken,
} from "./store";
import { VERIFY_TTL_MS } from "./tokens";

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

/**
 * The address is already registered, and the visitor submitted a password.
 *
 * Downloading the invoice is what they came for; the account is a toll we put
 * in front of it deliberately. Turning a returning customer around at that toll
 * — on a form where they have just typed their own password — is friction that
 * buys nothing and loses the very signup it was meant to collect. If the
 * credentials are theirs, sign them in and let the flow continue exactly as a
 * new account would: the caller navigates to the same place either way.
 *
 * **The login throttle is consumed here, not the signup one.** Without that,
 * this branch is a password oracle sitting behind a weaker limit than
 * `/login`'s — same verification, same reward, but counted per-IP for signups
 * rather than per-IP-and-address for sign-ins. It keys identically to
 * `loginAction` so attempts against one address are counted once, wherever in
 * the application they were made.
 *
 * The message does say the address is taken. That is an enumeration signal, and
 * an unavoidable one: any signup form reveals whether an address is available
 * by whether it succeeds. Given it cannot be hidden, it is more useful said out
 * loud — the alternative is a returning user staring at "those details do not
 * match" on a *signup* form with no idea why.
 */
async function signInExistingOwner(
  email: string,
  password: string,
  name: string,
): Promise<AccountFormState> {
  const throttleKey = `${await requesterIp()}:${email}`;
  const limit = await consumeLoginAttempt(throttleKey);
  if (!limit.allowed) {
    const minutes = Math.max(1, Math.ceil(limit.retryAfterSeconds / 60));
    return {
      status: "error",
      message: `Too many attempts for that address. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`,
      values: { name, email },
    };
  }

  const result = await authenticate(email, password);

  if (!result.ok) {
    return {
      status: "error",
      message:
        result.reason === "inactive"
          ? "That account has been deactivated. Ask an owner to restore it."
          : "That email already has an account, and that password does not match it.",
      fieldErrors:
        result.reason === "inactive" ? undefined : { password: "Check it, or reset it." },
      values: { name, email },
    };
  }

  await clearLoginAttempts(throttleKey);
  await createSession(result.user.id);
  await recordLogin(result.user.id);

  return { status: "success", message: "Signed in to your existing account." };
}

function fieldErrorsFrom(error: z.ZodError): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".");
    if (!(key in errors)) errors[key] = issue.message;
  }
  return errors;
}

/**
 * Create a new business plus its owner account. Self-serve signup: this
 * succeeds for any number of businesses, any number of times — the only
 * thing it refuses is a second signup with an email that is already
 * registered (to *any* business; login is by email, not by business).
 *
 * The business and its owner are inserted in one transaction so a failure
 * partway through (most commonly the email's unique-index violation) never
 * leaves an orphaned business row with no owner.
 */
export async function createOwnerAction(
  _previous: AccountFormState,
  formData: FormData,
): Promise<AccountFormState> {
  // Per-IP only, not per-email: a script attacking this endpoint picks a new
  // email on every attempt (the unique-index violation is the only thing
  // stopping it from succeeding), so keying on the submitted address would
  // let it rotate straight past the throttle.
  const limit = await consumeSignupAttempt(await requesterIp());
  if (!limit.allowed) {
    const minutes = Math.max(1, Math.ceil(limit.retryAfterSeconds / 60));
    return {
      status: "error",
      message: `Too many signup attempts from this network. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`,
    };
  }

  const parsed = createOwnerSchema.safeParse({
    name: text(formData, "name"),
    email: text(formData, "email"),
    password: String(formData.get("password") ?? ""),
    confirmPassword: String(formData.get("confirmPassword") ?? ""),
  });

  if (!parsed.success) {
    const values = { name: text(formData, "name"), email: text(formData, "email") };
    return {
      status: "error",
      message: "Check the highlighted fields.",
      fieldErrors: fieldErrorsFrom(parsed.error),
      values,
    };
  }

  const input = parsed.data;
  const hashedPassword = await hashPassword(input.password);

  // Runs the one-time legacy-user backfill before this new user exists, so a
  // first-ever signup after deployment cannot be grandfathered by accident.
  await prepareAccountTokenStore();

  let created: { id: string; name: string; email: string; businessId: string };
  try {
    created = await db.transaction((tx) =>
      // `emailVerified: false` because nothing here has proved the address
      // yet — the confirmation mail sent further down is that proof.
      createOwnerRecord(
        { name: input.name, email: input.email, hashedPassword, emailVerified: false },
        tx,
      ),
    );
  } catch (error) {
    if (isUniqueViolation(error)) {
      return signInExistingOwner(input.email, input.password, input.name);
    }
    throw error;
  }

  await createSession(created.id);

  await recordAudit({
    entityType: "users",
    entityId: created.id,
    userId: created.id,
    action: "created",
    summary: `${created.email} created as the account owner during setup.`,
  });

  // The account exists and the session is live either way — the wizard must
  // not stall on an SMTP round trip, and rolling back a created owner because
  // a mail server was unreachable would be worse than a missing message.
  //
  // But the failure is *reported*, not swallowed. Account-lifecycle mail is
  // the only route to a confirmed address, and confirmation is now what
  // `(app)/layout.tsx` requires before the application opens: a silent failure
  // here (most commonly `SYSTEM_SMTP_*` unset or wrong in production, which
  // `resolveSystemConfig` throws for) used to leave a new owner signed in,
  // waiting on a message that was never going to arrive, with nothing on
  // screen saying so. `/verify-email` reads this state and offers a resend.
  let verificationSent = true;
  let verificationTokenId: string | null = null;
  try {
    const { token, row } = await createAccountToken({
      kind: "verify_email",
      email: created.email,
      ttlMs: VERIFY_TTL_MS,
      userId: created.id,
    });
    verificationTokenId = row.id;
    const delivery = await queueEmail(
      "verification",
      created.email,
      { name: created.name, verifyUrl: `${env.APP_URL}/verify/${token}`, expiresInHours: 24 },
      { businessId: created.businessId, actorId: created.id, entityType: "users", entityId: created.id },
    );
    if (delivery.status === "failed") throw new Error(delivery.error ?? "Email delivery failed.");
  } catch (error) {
    verificationSent = false;
    if (verificationTokenId) {
      try {
        await revokeAccountToken(verificationTokenId);
      } catch (revokeError) {
        console.error("Could not revoke the undelivered verification token.", revokeError);
      }
    }
    console.error("Could not send the owner's verification email.", error);
  }

  return {
    status: "success",
    message: verificationSent
      ? "Account created. Check your inbox for the confirmation link."
      : "Account created, but the confirmation email could not be sent. You can request another from the confirmation screen.",
  };
}
