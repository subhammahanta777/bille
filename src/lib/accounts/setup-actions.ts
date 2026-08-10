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
import { businesses, themes, users } from "@/db/schema";
import { env } from "@/env";
import { record as recordAudit } from "@/lib/audit/log";
import { consumeSignupAttempt, requesterIp } from "@/lib/auth/rate-limit";
import { createSession } from "@/lib/auth/session";
import { queueEmail } from "@/lib/email/queue";

import { createOwnerSchema, type AccountFormState } from "./schema";
import {
  createAccountToken,
  isUniqueViolation,
  prepareAccountTokenStore,
  revokeAccountToken,
} from "./store";
import { VERIFY_TTL_MS } from "./tokens";

/**
 * Every new business starts with this placeholder name. Step 2 of the wizard
 * (`/setup/business`, via `saveBusinessDetailsAction`) immediately overwrites
 * it — the owner-creation form only asks for the owner's own name/email/
 * password, not the business name, so `businesses.name` (not-null) needs
 * *something* to start with.
 */
const DEFAULT_BUSINESS_NAME = "My Business";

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
  const limit = consumeSignupAttempt(await requesterIp());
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
    created = await db.transaction(async (tx) => {
      const [business] = await tx
        .insert(businesses)
        .values({ name: DEFAULT_BUSINESS_NAME })
        .returning({ id: businesses.id });
      if (!business) throw new Error("The business could not be created.");

      // A brand-new business starts with no themes, which left the branding
      // picker empty and gave documents nothing to select. Provision the house
      // default here so every business has one from the moment it exists — the
      // column defaults supply the actual Action-Blue style, so only the
      // identity fields need stating. Inside the same transaction as the
      // business, so a business never exists without its default theme.
      await tx.insert(themes).values({
        businessId: business.id,
        name: "Bille Default",
        description:
          "The house style: Action Blue as the only accent, ink-black text on white, hairline rules, no shadows.",
        scope: "account",
        isDefault: true,
        isSystem: true,
      });

      const [row] = await tx
        .insert(users)
        .values({
          businessId: business.id,
          name: input.name,
          email: input.email,
          role: "owner",
          hashedPassword,
          isActive: true,
        })
        .returning({
          id: users.id,
          name: users.name,
          email: users.email,
          businessId: users.businessId,
        });
      if (!row) throw new Error("The owner account could not be created.");

      return row;
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return {
        status: "error",
        message: "That email is already registered. Sign in instead.",
        fieldErrors: { email: "Already registered." },
        values: { name: input.name, email: input.email },
      };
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
