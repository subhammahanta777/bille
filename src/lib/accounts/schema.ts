/**
 * Form contracts for the account-lifecycle flows. Pure zod — the accept/reset
 * pages are client components and validate against exactly what the actions
 * validate against.
 */

import { z } from "zod";

import { passwordSchema } from "@/lib/team/schema";

export { passwordSchema };

export const emailField = z
  .string()
  .trim()
  .min(1, "Enter an email address.")
  .max(320, "That email address is too long.")
  .pipe(z.email("Enter a valid email address."))
  .transform((value) => value.toLowerCase());

/** Step 1 of the setup wizard: the owner account itself. */
export const createOwnerSchema = z
  .object({
    name: z.string().trim().min(1, "Enter your name.").max(120),
    email: emailField,
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((value) => value.password === value.confirmPassword, {
    message: "The two passwords do not match.",
    path: ["confirmPassword"],
  });

export type CreateOwnerInput = z.infer<typeof createOwnerSchema>;

/** A new password entered against a token (reset) or an invitation. */
export const setPasswordSchema = z
  .object({
    token: z.string().min(1),
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((value) => value.password === value.confirmPassword, {
    message: "The two passwords do not match.",
    path: ["confirmPassword"],
  });

export const requestPasswordResetSchema = z.object({ email: emailField });

export const changeOwnPasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password."),
    newPassword: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((value) => value.newPassword === value.confirmPassword, {
    message: "The two new passwords do not match.",
    path: ["confirmPassword"],
  });

export const requestEmailChangeSchema = z.object({ newEmail: emailField });

export interface AccountFormState {
  status: "idle" | "error" | "success";
  message?: string;
  fieldErrors?: Record<string, string>;
  /** Safe values to repopulate after a failed action; never contains passwords. */
  values?: { name?: string; email?: string };
}

export const emptyAccountFormState: AccountFormState = { status: "idle" };
