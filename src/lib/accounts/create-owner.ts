/**
 * The three rows that make an account exist: a `businesses` row, its house
 * default theme, and the owner `users` row.
 *
 * Lifted out of `createOwnerAction` (`./setup-actions.ts`) because Google SSO
 * has to create exactly the same three, in the same order, with the same
 * defaults — for a first sign-in there is no password to hash and nothing to
 * verify by email, but everything else is identical. A second hand-written
 * copy of this transaction body would drift the moment one of the two callers
 * gained a column.
 *
 * Takes the transaction handle rather than opening one: both callers wrap this
 * in work of their own that has to succeed or fail with these rows (the
 * password flow catches the email unique-index violation around it), and a
 * nested `db.transaction` here would be a savepoint, not the same atomic unit.
 *
 * Kept free of `"use server"` — this is a repository helper called from server
 * actions and route handlers, not an action itself.
 */

import { type Database, type Transaction } from "@/db/client";
import { businesses, themes, users } from "@/db/schema";

import { markEmailVerified } from "./store";

type Db = Database | Transaction;

/**
 * Every new business starts with this placeholder name. Step 2 of the wizard
 * (`/setup/business`, via `saveBusinessDetailsAction`) immediately overwrites
 * it — the owner-creation form only asks for the owner's own name/email/
 * password, not the business name, so `businesses.name` (not-null) needs
 * *something* to start with.
 */
const DEFAULT_BUSINESS_NAME = "My Business";

/**
 * What `users.hashedPassword` holds for an owner who has no password.
 *
 * The column is `notNull()` (see `users` in `@/db/schema`) and this build may
 * not generate a migration, so a Google-only account still needs *some* string
 * there. This one is deliberately unproducible by `hashPassword` — it carries
 * neither the `sha256$` prefix nor a bcrypt salt — so `verifyPassword` returns
 * false for every plaintext (it refuses to throw on a non-bcrypt stored value;
 * see its own comment), which means `authenticate` can never sign this row in
 * through the password form. Nothing rewrites it either: the `needsRehash`
 * upgrade only runs *after* a successful verify.
 */
const NO_PASSWORD_SENTINEL = "!no-password";

export async function createOwnerRecord(
  input: {
    name: string;
    email: string;
    hashedPassword: string | null;
    emailVerified: boolean;
  },
  tx: Db,
): Promise<{ id: string; name: string; email: string; businessId: string }> {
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
    name: "Finvoyce Default",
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
      hashedPassword: input.hashedPassword ?? NO_PASSWORD_SENTINEL,
      isActive: true,
    })
    .returning({
      id: users.id,
      name: users.name,
      email: users.email,
      businessId: users.businessId,
    });
  if (!row) throw new Error("The owner account could not be created.");

  // Same justification as `acceptInvitationAction`: the flow that got here
  // already proved control of the address, so mailing a verification link
  // would ask the person to prove the same thing twice. For Google SSO the
  // proof is Google's own assertion. In the caller's transaction so an owner
  // is never created verified-but-unrecorded, or recorded without the user.
  if (input.emailVerified) await markEmailVerified(row.id, row.email, tx);

  return row;
}
