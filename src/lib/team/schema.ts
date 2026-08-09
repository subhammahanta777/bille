/**
 * Team management contracts (§3 — "the ability to add or remove team members and
 * assign roles belongs to the owner", and "Password management … should be
 * available to the owner").
 *
 * Pure zod; the forms are client components and validate against exactly what
 * the actions validate against.
 */

import { z } from "zod";

import type { UserPermissions } from "@/db/schema";

export const USER_ROLES = ["owner", "team_member", "accountant"] as const;

/**
 * The password rule.
 *
 * A length floor and nothing else, deliberately: composition rules ("one symbol,
 * one digit") measurably push people towards `Password1!` and are no longer
 * recommended by NIST. Twelve characters with no other constraint is the modern
 * advice, and the hash is bcrypt at the cost configured in `src/db/password.ts`.
 */
export const passwordSchema = z
  .string()
  .min(12, "Use at least 12 characters.")
  .max(200, "That password is too long.");

export const inviteUserSchema = z.object({
  name: z.string().trim().min(1, "Enter their name.").max(120),
  email: z
    .string()
    .trim()
    .min(1, "Enter their email address.")
    .max(320)
    .pipe(z.email("Enter a valid email address."))
    .transform((value) => value.toLowerCase()),
  role: z.enum(USER_ROLES),
  password: passwordSchema,
});

export type InviteUserInput = z.infer<typeof inviteUserSchema>;

export const updateMemberSchema = z.object({
  userId: z.string().uuid(),
  name: z.string().trim().min(1, "Enter their name.").max(120),
  role: z.enum(USER_ROLES),
  isActive: z.boolean(),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password."),
    newPassword: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((value) => value.newPassword === value.confirmPassword, {
    message: "The two new passwords do not match.",
    path: ["confirmPassword"],
  });

export const resetMemberPasswordSchema = z.object({
  userId: z.string().uuid(),
  newPassword: passwordSchema,
});

export interface TeamFormState {
  status: "idle" | "error" | "success";
  message?: string;
  fieldErrors?: Record<string, string>;
}

export const emptyTeamFormState: TeamFormState = { status: "idle" };

/**
 * The per-user overrides an owner may set on a team member, in the order they
 * are shown. Mirrors `OVERRIDE_KEYS` in `src/lib/auth/permissions.ts` — the
 * three ungrantable capabilities (team, tax and payment settings) are absent
 * here because they are absent there, and offering a switch that the permission
 * engine ignores would be a lie in the interface.
 */
export const OVERRIDE_FIELDS: readonly {
  key: keyof UserPermissions;
  label: string;
  description: string;
}[] = [
  { key: "documentsCreate", label: "Create documents", description: "Raise invoices and estimates." },
  { key: "documentsEdit", label: "Edit documents", description: "Change a draft before it is issued." },
  { key: "documentsDelete", label: "Delete drafts", description: "Remove a document that was never issued." },
  { key: "documentsSend", label: "Issue and send", description: "Allocate a number and send to the client." },
  { key: "clientsManage", label: "Manage clients", description: "Add, edit and archive the directory." },
  { key: "productsManage", label: "Manage products", description: "Change the catalogue and its prices." },
  { key: "expensesManage", label: "Manage expenses", description: "Record and edit costs." },
  { key: "paymentsManage", label: "Record payments", description: "Mark invoices paid and log receipts." },
  { key: "reportsView", label: "View financials", description: "See totals, reporting and the expense ledger." },
  { key: "exportsRun", label: "Run exports", description: "Download records as CSV." },
  { key: "settingsManage", label: "Change settings", description: "Business details and document defaults." },
  { key: "themesManage", label: "Manage branding", description: "Logos and document themes." },
];
