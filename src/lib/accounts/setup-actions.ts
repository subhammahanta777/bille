"use server";

/**
 * Owner creation — the one mutation `/setup` performs before the account it
 * is configuring even exists, so it cannot go through `requirePermission`
 * like everything else in this codebase. Its guard is the advisory lock
 * documented on `createOwnerAction` instead. See `./setup.ts` for the pure
 * gate this pairs with.
 */

import { sql } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db/client";
import { hashPassword } from "@/db/password";
import { users } from "@/db/schema";
import { env } from "@/env";
import { record as recordAudit } from "@/lib/audit/log";
import { createSession } from "@/lib/auth/session";
import { queueEmail } from "@/lib/email/queue";

import { createOwnerSchema, type AccountFormState } from "./schema";
import { createAccountToken } from "./store";
import { VERIFY_TTL_MS } from "./tokens";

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

/** One fixed key: every advisory-lock caller contends for the same slot. */
const SETUP_LOCK_KEY = 411_411_001;

/**
 * Create the owner account. Only ever succeeds once per installation.
 *
 * The advisory lock (held for the transaction) is what makes the "zero users"
 * check race-safe: two browsers submitting the wizard at the same instant
 * serialise on the lock instead of both reading "no owner yet" and both
 * inserting one. This is the actual lock; `resolveSetupGate` in `./setup.ts`
 * is the UI-facing read of the same fact and is not itself a security
 * boundary — a hand-crafted POST here still meets this check.
 */
export async function createOwnerAction(
  _previous: AccountFormState,
  formData: FormData,
): Promise<AccountFormState> {
  const parsed = createOwnerSchema.safeParse({
    name: text(formData, "name"),
    email: text(formData, "email"),
    password: String(formData.get("password") ?? ""),
    confirmPassword: String(formData.get("confirmPassword") ?? ""),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Check the highlighted fields.",
      fieldErrors: fieldErrorsFrom(parsed.error),
    };
  }

  const input = parsed.data;
  const hashedPassword = await hashPassword(input.password);

  const created = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${SETUP_LOCK_KEY})`);

    const [existing] = await tx.select({ id: users.id }).from(users).limit(1);
    if (existing) return null;

    const [row] = await tx
      .insert(users)
      .values({
        name: input.name,
        email: input.email,
        role: "owner",
        hashedPassword,
        isActive: true,
      })
      .returning({ id: users.id, name: users.name, email: users.email });

    return row ?? null;
  });

  if (!created) {
    return {
      status: "error",
      message: "Setup has already been completed for this installation. Sign in instead.",
    };
  }

  await createSession(created.id);

  await recordAudit({
    entityType: "users",
    entityId: created.id,
    userId: created.id,
    action: "created",
    summary: `${created.email} created as the account owner during setup.`,
  });

  // Best-effort: the wizard must not stall on outbound mail. Creation itself
  // never depends on this succeeding.
  try {
    const { token } = await createAccountToken({
      kind: "verify_email",
      email: created.email,
      ttlMs: VERIFY_TTL_MS,
      userId: created.id,
    });
    await queueEmail(
      "verification",
      created.email,
      { name: created.name, verifyUrl: `${env.APP_URL}/verify/${token}`, expiresInHours: 24 },
      { actorId: created.id, entityType: "users", entityId: created.id },
    );
  } catch (error) {
    console.error("Could not send the owner's verification email.", error);
  }

  return { status: "success", message: "Account created." };
}
