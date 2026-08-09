/**
 * Team invitation form contracts (approved-scope item 2).
 *
 * `USER_ROLES` and the password rule are the same ones `@/lib/team/schema.ts`
 * already declares — re-declared here rather than imported so this module has
 * no dependency on a file this build does not own, but they must stay in step
 * with `db/schema.ts`'s `user_role` enum.
 */

import { z } from "zod";

import { emailField, setPasswordSchema, type AccountFormState } from "@/lib/accounts/schema";

export type { AccountFormState };

export const USER_ROLES = ["team_member", "accountant"] as const;
export type InvitableRole = (typeof USER_ROLES)[number];

export const createInvitationSchema = z.object({
  email: emailField,
  name: z.string().trim().max(120).optional().default(""),
  role: z.enum(USER_ROLES),
  message: z.string().trim().max(500).optional().default(""),
});

export type CreateInvitationInput = z.infer<typeof createInvitationSchema>;

/** Accepting an invitation: the token identifies the invite, the rest sets a password. */
export const acceptInvitationSchema = setPasswordSchema;
