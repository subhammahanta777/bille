/**
 * Login form contract — schema and state shape.
 *
 * Split out of `./actions.ts` because a `"use server"` module may only export
 * async functions, and the client form needs the state type and the initial
 * value. No imports beyond zod, so this is safe in a client bundle.
 */

import { z } from "zod";

export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, "Enter your email address.")
    .max(320, "That email address is too long.")
    .pipe(z.email("Enter a valid email address."))
    .transform((value) => value.toLowerCase()),
  /**
   * Only `min(1)` — a login form must never restate the password policy. Doing
   * so tells an attacker which guesses are not worth making.
   */
  password: z.string().min(1, "Enter your password.").max(1024),
  /** Where to land after signing in. Validated as a same-site path in the action. */
  redirectTo: z.string().optional(),
});

export type LoginInput = z.infer<typeof loginSchema>;

export interface LoginFormState {
  /** Message shown above the form; `undefined` when the form has not failed. */
  message?: string;
  fieldErrors?: {
    email?: string;
    password?: string;
  };
  /** Echoed back so a failed submit does not clear what the user typed. */
  email?: string;
}

export const emptyLoginState: LoginFormState = {};

/**
 * Only same-site, absolute-path destinations survive. Anything else — a
 * protocol-relative `//evil.example`, an absolute URL, a path traversal — falls
 * back to the dashboard, so `?next=` cannot be used as an open redirect.
 */
export function safeRedirectTarget(value: string | undefined | null, fallback = "/dashboard"): string {
  if (!value) return fallback;
  if (!value.startsWith("/")) return fallback;
  if (value.startsWith("//")) return fallback;
  if (value.startsWith("/login")) return fallback;
  if (value.includes("\\") || value.includes("://")) return fallback;
  return value;
}
