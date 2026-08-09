/**
 * Form contracts for the `/settings/email` screen. Pure zod, importable from
 * the client form component and validated again by the Server Action — the
 * same split every other settings screen uses.
 */

import { z } from "zod";

import { EMAIL_TEMPLATES } from "./types";

export interface EmailFormState {
  status: "idle" | "error" | "success";
  message?: string;
  /** Extra detail under the message — the transport's own error text. */
  detail?: string;
  fieldErrors?: Record<string, string>;
}

export const emptyEmailFormState: EmailFormState = { status: "idle" };

const optionalText = (max: number) => z.string().trim().max(max).optional().default("");
const optionalEmail = (label: string) =>
  optionalText(320).refine(
    (value) => value === "" || z.email().safeParse(value).success,
    `Enter a valid ${label}.`,
  );

export const smtpSettingsSchema = z.object({
  host: z.string().trim().min(1, "Enter the SMTP host.").max(255),
  port: z.coerce.number().int().min(1, "Enter a port between 1 and 65535.").max(65535),
  secure: z.boolean().default(false),
  username: optionalText(255),
  /** Blank keeps whatever password is already stored. */
  password: z.string().max(500).optional().default(""),
  allowInvalidCertificate: z.boolean().default(false),
});

export type SmtpSettingsInput = z.infer<typeof smtpSettingsSchema>;

export const senderIdentitySchema = z.object({
  senderName: optionalText(200),
  senderEmail: optionalEmail("sender email address"),
  replyToEmail: optionalEmail("reply-to address"),
  bccEmail: optionalEmail("BCC address"),
});

export type SenderIdentityInput = z.infer<typeof senderIdentitySchema>;

export const testEmailSchema = z.object({
  to: z.email("Enter a valid email address."),
  template: z.enum(EMAIL_TEMPLATES),
});
