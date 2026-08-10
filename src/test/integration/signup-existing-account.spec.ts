/**
 * Signing up with an address that already has an account.
 *
 * The landing page puts the account in front of the download on purpose, and a
 * returning customer meeting that gate types the credentials they already have.
 * `createOwnerAction` treats that as a sign-in rather than a refusal — so the
 * claim runs and they get their invoice — which means this branch **verifies a
 * password**, and everything a login path has to get right applies to it.
 *
 * What is asserted here is exactly that: the right password gets in, the wrong
 * one does not, a deactivated account never gets in whatever it types, and none
 * of it disturbs the ordinary case of a genuinely new address.
 */
import { describe, expect, it } from "vitest";

import { db } from "@/db/client";
import { hashPassword } from "@/db/password";
import { sessions, users } from "@/db/schema";
import { createOwnerAction } from "@/lib/accounts/setup-actions";
import { emptyAccountFormState } from "@/lib/accounts/schema";
import { eq } from "drizzle-orm";

import { createBusiness, createUser } from "../support/fixtures";

const PASSWORD = "correct-horse-battery";

/** The shape `createOwnerAction` reads — it takes a FormData, not an object. */
function signupForm(values: {
  name: string;
  email: string;
  password: string;
  confirmPassword?: string;
}): FormData {
  const form = new FormData();
  form.set("name", values.name);
  form.set("email", values.email);
  form.set("password", values.password);
  form.set("confirmPassword", values.confirmPassword ?? values.password);
  return form;
}

async function seedOwnerWithPassword(overrides: { isActive?: boolean } = {}) {
  const business = await createBusiness();
  const user = await createUser({
    businessId: business.id,
    role: "owner",
    isActive: overrides.isActive ?? true,
  });
  await db
    .update(users)
    .set({ hashedPassword: await hashPassword(PASSWORD) })
    .where(eq(users.id, user.id));
  return user;
}

async function sessionCountFor(userId: string): Promise<number> {
  const rows = await db.select({ id: sessions.id }).from(sessions).where(eq(sessions.userId, userId));
  return rows.length;
}

describe("signing up with an address that already has an account", () => {
  it("signs the existing owner in and reports success, so the claim can run", async () => {
    const existing = await seedOwnerWithPassword();

    const result = await createOwnerAction(
      emptyAccountFormState,
      signupForm({ name: "Whoever", email: existing.email, password: PASSWORD }),
    );

    expect(result.status).toBe("success");
    // A live session is the whole point: /setup/claim runs `requireUser()`.
    expect(await sessionCountFor(existing.id)).toBe(1);

    // And no second account was created for that address.
    const rows = await db.select({ id: users.id }).from(users).where(eq(users.email, existing.email));
    expect(rows).toHaveLength(1);
  });

  it("refuses the wrong password and creates no session", async () => {
    const existing = await seedOwnerWithPassword();

    const result = await createOwnerAction(
      emptyAccountFormState,
      signupForm({ name: "Whoever", email: existing.email, password: "not-the-right-one" }),
    );

    expect(result.status).toBe("error");
    expect(await sessionCountFor(existing.id)).toBe(0);
  });

  it("refuses a deactivated account even with the right password", async () => {
    const existing = await seedOwnerWithPassword({ isActive: false });

    const result = await createOwnerAction(
      emptyAccountFormState,
      signupForm({ name: "Whoever", email: existing.email, password: PASSWORD }),
    );

    expect(result.status).toBe("error");
    expect(await sessionCountFor(existing.id)).toBe(0);
  });

  it("still creates a brand-new account for an address nobody holds", async () => {
    const email = `fresh-${Date.now()}@fixtures.test`;

    const result = await createOwnerAction(
      emptyAccountFormState,
      signupForm({ name: "Fresh Owner", email, password: PASSWORD }),
    );

    expect(result.status).toBe("success");
    const [row] = await db
      .select({ id: users.id, role: users.role })
      .from(users)
      .where(eq(users.email, email));
    expect(row?.role).toBe("owner");
  });
});
