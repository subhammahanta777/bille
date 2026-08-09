"use server";

/**
 * Server Actions behind `/settings/email`.
 *
 * Every mutation here — saving SMTP credentials, changing the sender identity,
 * sending a real test message — asks `manage_settings` before touching
 * anything, the same permission the rest of the general settings screen uses.
 * §3's "team member cannot change tax or payment settings" example does not
 * name email specifically, and email delivery is general configuration rather
 * than a financial control, so it sits with `manage_settings` rather than
 * getting its own permission action (which would mean touching the shared
 * matrix in `@/lib/auth`, outside this build's owned paths).
 */

import { refresh } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db/client";
import { settings } from "@/db/schema";
import { isAuthorizationError, requirePermission } from "@/lib/auth";
import { record as recordAudit } from "@/lib/audit/log";

import { writeStoredSmtpConfig, clearStoredSmtpConfig } from "./credential-store";
import { resolveConfig, sendEmail } from "./send";
import { verifyTransport } from "./transport";
import { TEMPLATE_REGISTRY } from "./templates";
import { senderIdentitySchema, smtpSettingsSchema, testEmailSchema, type EmailFormState } from "./schema";

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

function checked(formData: FormData, name: string): boolean {
  return formData.get(name) === "on" || formData.get(name) === "true";
}

function fieldErrorsFrom(error: z.ZodError): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".");
    if (!(key in errors)) errors[key] = issue.message;
  }
  return errors;
}

/* -------------------------------------------------------------------------- */
/* SMTP transport                                                             */
/* -------------------------------------------------------------------------- */

export async function saveSmtpAction(
  _previous: EmailFormState,
  formData: FormData,
): Promise<EmailFormState> {
  let user;
  try {
    user = await requirePermission("manage_settings");
  } catch (error) {
    if (isAuthorizationError(error)) return { status: "error", message: error.message };
    throw error;
  }

  const parsed = smtpSettingsSchema.safeParse({
    host: text(formData, "host"),
    port: text(formData, "port"),
    secure: checked(formData, "secure"),
    username: text(formData, "username"),
    password: (formData.get("password") ?? "").toString(),
    allowInvalidCertificate: checked(formData, "allowInvalidCertificate"),
  });

  if (!parsed.success) {
    return { status: "error", message: "Check the highlighted fields.", fieldErrors: fieldErrorsFrom(parsed.error) };
  }

  const { encrypted } = await writeStoredSmtpConfig(user.businessId, {
    host: parsed.data.host,
    port: parsed.data.port,
    secure: parsed.data.secure,
    username: parsed.data.username,
    // Blank means "keep what's already stored" — see credential-store.ts.
    password: parsed.data.password === "" ? null : parsed.data.password,
    allowInvalidCertificate: parsed.data.allowInvalidCertificate,
  });

  await recordAudit({
    entityType: "email_smtp_config",
    action: "updated",
    summary: `SMTP settings updated (${parsed.data.host}:${parsed.data.port}).`,
  });

  refresh();

  return {
    status: "success",
    message: "SMTP settings saved.",
    detail: encrypted
      ? undefined
      : "The password is stored without encryption — set MAIL_SECRET_KEY in the environment to encrypt it at rest.",
  };
}

export async function clearSmtpAction(
  _previous: EmailFormState,
  _formData: FormData,
): Promise<EmailFormState> {
  let user;
  try {
    user = await requirePermission("manage_settings");
  } catch (error) {
    if (isAuthorizationError(error)) return { status: "error", message: error.message };
    throw error;
  }

  await clearStoredSmtpConfig(user.businessId);
  await recordAudit({
    entityType: "email_smtp_config",
    action: "deleted",
    summary: "SMTP settings cleared. Mail falls back to the development mailbox.",
  });

  refresh();

  return { status: "success", message: "SMTP settings cleared." };
}

/** "Test connection" — a HELO/auth round trip, no message sent. */
export async function testSmtpConnectionAction(
  _previous: EmailFormState,
  _formData: FormData,
): Promise<EmailFormState> {
  let user;
  try {
    user = await requirePermission("manage_settings");
  } catch (error) {
    if (isAuthorizationError(error)) return { status: "error", message: error.message };
    throw error;
  }

  const config = await resolveConfig(user.businessId);
  if (!config.smtp) {
    return { status: "error", message: "No SMTP server is configured yet." };
  }

  const result = await verifyTransport(config.smtp);
  return result.ok
    ? { status: "success", message: "Connected. The server accepted the credentials." }
    : { status: "error", message: "The connection failed.", detail: result.error ?? undefined };
}

/* -------------------------------------------------------------------------- */
/* Sender identity                                                            */
/* -------------------------------------------------------------------------- */

export async function saveSenderIdentityAction(
  _previous: EmailFormState,
  formData: FormData,
): Promise<EmailFormState> {
  let user;
  try {
    user = await requirePermission("manage_settings");
  } catch (error) {
    if (isAuthorizationError(error)) return { status: "error", message: error.message };
    throw error;
  }

  const parsed = senderIdentitySchema.safeParse({
    senderName: text(formData, "senderName"),
    senderEmail: text(formData, "senderEmail"),
    replyToEmail: text(formData, "replyToEmail"),
    bccEmail: text(formData, "bccEmail"),
  });

  if (!parsed.success) {
    return { status: "error", message: "Check the highlighted fields.", fieldErrors: fieldErrorsFrom(parsed.error) };
  }

  const values = Object.fromEntries(
    Object.entries(parsed.data).map(([key, value]) => [key, value === "" ? null : value]),
  );

  const [existing] = await db
    .select()
    .from(settings)
    .where(eq(settings.businessId, user.businessId))
    .limit(1);

  await db
    .insert(settings)
    .values({ businessId: user.businessId, ...values })
    .onConflictDoUpdate({ target: settings.businessId, set: { ...values, updatedAt: new Date() } });

  await recordAudit({
    entityType: "settings",
    entityId: user.businessId,
    action: existing ? "updated" : "created",
    summary: "Email sender identity updated.",
  });

  refresh();

  return { status: "success", message: "Sender identity saved." };
}

/* -------------------------------------------------------------------------- */
/* Test email                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Sends one real message through whatever is currently configured — SMTP if
 * it is set up and this is production, the development mailbox otherwise —
 * using a template's own sample data. Reports exactly what `sendEmail()`
 * reports: `written_to_mailbox` with the file path, `sent` with the message
 * id, or `failed` with the transport's own error text.
 */
export async function sendTestEmailAction(
  _previous: EmailFormState,
  formData: FormData,
): Promise<EmailFormState> {
  let user;
  try {
    user = await requirePermission("manage_settings");
  } catch (error) {
    if (isAuthorizationError(error)) return { status: "error", message: error.message };
    throw error;
  }

  const parsed = testEmailSchema.safeParse({
    to: text(formData, "to"),
    template: text(formData, "template"),
  });

  if (!parsed.success) {
    return { status: "error", message: "Check the highlighted fields.", fieldErrors: fieldErrorsFrom(parsed.error) };
  }

  const entry = TEMPLATE_REGISTRY[parsed.data.template];
  const result = await sendEmail(parsed.data.template, parsed.data.to, entry.sample(), {
    businessId: user.businessId,
    entityType: "email_test",
  });

  if (result.status === "failed") {
    return {
      status: "error",
      message: `Sending "${entry.label}" failed.`,
      detail: result.error ?? undefined,
    };
  }

  if (result.status === "written_to_mailbox") {
    return {
      status: "success",
      message: `"${entry.label}" written to the development mailbox.`,
      detail: result.mailboxPath ?? undefined,
    };
  }

  return {
    status: "success",
    message: `"${entry.label}" sent to ${parsed.data.to}.`,
    detail: result.messageId ? `Message id: ${result.messageId}` : undefined,
  };
}
