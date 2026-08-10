"use server";

/**
 * Reminder mutations: saving the rule schedule and message templates
 * (`manage_settings`), and the manual "send reminder now" action
 * (`send_document` — the same permission that gates emailing a document at
 * all).
 */

import { refresh } from "next/cache";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db/client";
import { clients, documents, settings } from "@/db/schema";
import { isAuthorizationError, requirePermission } from "@/lib/auth";
import { record as recordAudit } from "@/lib/audit/log";
import { signPublicLinkToken } from "@/lib/public-links/token";
// `sendEmail`, not `queueEmail` — deliberately. `@/lib/email/queue` contains a
// (guarded, runtime-safe) `import("bullmq")`, but Next's bundler resolves a
// dynamic import's module graph at *compile* time regardless of the guard
// around it, and `ioredis` — bullmq's own dependency — is not installed (see
// `src/test/README.md`). Importing `@/lib/email/queue` from this file, which
// a client form component references, broke compilation of every page that
// rendered that form. A manual "send now" click is a single message the user
// is already waiting on a response for, so sending it synchronously is not a
// regression — see this task's reported blockers for the scheduled path,
// which does still use the queue from a worker-only module nothing page-side
// imports.
import { sendEmail } from "@/lib/email/send";
import { daysBetween, documentTypeLabel, formatDate, isUuid, todayIso } from "@/lib/documents/types";
import { format as formatMoney, money, subtract } from "@/lib/money/money";
import { getSettings } from "@/lib/settings/queries";
import { env } from "@/env";

import { recordReminderSent } from "./log";
import { reminderSettingsSchema, type ReminderFormState } from "./schema";
import { renderTemplateString } from "./template";

function fieldErrorsFrom(error: z.ZodError): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".");
    if (!(key in errors)) errors[key] = issue.message;
  }
  return errors;
}

/* -------------------------------------------------------------------------- */
/* Settings                                                                   */
/* -------------------------------------------------------------------------- */

export async function saveReminderSettingsAction(
  _previous: ReminderFormState,
  formData: FormData,
): Promise<ReminderFormState> {
  try {
    const user = await requirePermission("manage_settings");

    const [existing] = await db.select().from(settings).where(eq(settings.businessId, user.businessId)).limit(1);

    let rules: unknown = [];
    const rulesRaw = formData.get("rulesJson");
    if (typeof rulesRaw === "string" && rulesRaw.trim() !== "") {
      try {
        rules = JSON.parse(rulesRaw);
      } catch {
        return { status: "error", message: "The reminder rules could not be read. Try again." };
      }
    }

    const parsed = reminderSettingsSchema.safeParse({
      remindersEnabled: formData.get("remindersEnabled") === "on",
      rules,
      reminderSubjectTemplate: formData.get("reminderSubjectTemplate") ?? "",
      reminderBodyTemplate: formData.get("reminderBodyTemplate") ?? "",
    });

    if (!parsed.success) {
      return {
        status: "error",
        message: "Check the highlighted fields.",
        fieldErrors: fieldErrorsFrom(parsed.error),
      };
    }

    const values = {
      remindersEnabled: parsed.data.remindersEnabled,
      reminderRules: parsed.data.rules,
      reminderSubjectTemplate: parsed.data.reminderSubjectTemplate || null,
      reminderBodyTemplate: parsed.data.reminderBodyTemplate || null,
    };

    await db
      .insert(settings)
      .values({ businessId: user.businessId, ...values })
      .onConflictDoUpdate({ target: settings.businessId, set: { ...values, updatedAt: new Date() } });

    await recordAudit({
      businessId: user.businessId,
      entityType: "settings",
      entityId: user.businessId,
      action: existing ? "updated" : "created",
      summary: "Payment reminder settings updated.",
    });

    refresh();
    return { status: "success", message: "Reminder settings saved." };
  } catch (error) {
    if (isAuthorizationError(error)) return { status: "error", message: error.message };
    throw error;
  }
}

/* -------------------------------------------------------------------------- */
/* Manual "send reminder now"                                                */
/* -------------------------------------------------------------------------- */

export async function sendReminderNowAction(
  _previous: ReminderFormState,
  formData: FormData,
): Promise<ReminderFormState> {
  let user;
  try {
    user = await requirePermission("send_document");
  } catch (error) {
    if (isAuthorizationError(error)) return { status: "error", message: error.message };
    throw error;
  }

  const documentId = formData.get("documentId");
  if (typeof documentId !== "string" || !isUuid(documentId)) {
    return { status: "error", message: "That invoice could not be found." };
  }

  const [row] = await db
    .select({
      id: documents.id,
      documentType: documents.documentType,
      status: documents.status,
      number: documents.number,
      currency: documents.currency,
      totalAmount: documents.totalAmount,
      dueDate: documents.dueDate,
      clientName: clients.companyName,
      clientContact: clients.contactPerson,
      clientEmail: clients.email,
    })
    .from(documents)
    .innerJoin(clients, eq(clients.id, documents.clientId))
    .where(and(eq(documents.id, documentId), eq(documents.businessId, user.businessId)))
    .limit(1);

  if (!row) return { status: "error", message: "That invoice could not be found." };
  if (row.documentType !== "invoice") {
    return { status: "error", message: "Reminders can only be sent for invoices." };
  }
  if (row.status !== "unpaid" && row.status !== "overdue") {
    return { status: "error", message: "Reminders can only be sent for an unpaid or overdue invoice." };
  }
  if (!row.dueDate) return { status: "error", message: "This invoice has no due date set." };
  if (!row.clientEmail) return { status: "error", message: "This client has no email address on file." };

  const settingsRow = await getSettings();
  const locale = settingsRow?.defaultLocale ?? "en-GB";
  const today = todayIso();
  const diffDays = daysBetween(row.dueDate, today);

  // One document, not a set — a plain aggregate, not the correlated-subquery
  // pattern `candidates.ts` needs when scanning every open invoice at once.
  const [paidRow] = await db.execute<{ total: string | number }>(
    sql`select coalesce(sum(amount), 0)::bigint as total from payments where document_id = ${documentId}`,
  );
  const total = money(row.totalAmount, row.currency);
  const paidMinor = Number(paidRow?.total ?? 0);
  const amountDue = subtract(total, money(paidMinor, row.currency));

  const message = settingsRow?.reminderBodyTemplate
    ? renderTemplateString(settingsRow.reminderBodyTemplate, {
        businessName: settingsRow.businessName ?? "",
        documentTypeLabel: documentTypeLabel("invoice"),
        number: row.number ?? "",
        clientContact: row.clientContact ?? row.clientName,
        total: formatMoney(amountDue, locale),
        dueDate: formatDate(row.dueDate),
      })
    : null;

  const result = await sendEmail(
    "payment_reminder",
    { address: row.clientEmail, name: row.clientContact ?? row.clientName },
    {
      documentTypeLabel: documentTypeLabel("invoice"),
      documentNumber: row.number ?? "—",
      clientName: row.clientContact ?? row.clientName,
      dueDate: row.dueDate,
      amountDue,
      daysOverdue: diffDays,
      // The public payable link, not `/invoices/[id]` (the owner's own
      // authenticated route) — the recipient has no account to log in with.
      viewUrl: `${env.APP_URL.replace(/\/+$/, "")}/pay/${signPublicLinkToken(row.id, null)}`,
      message,
      paymentInstructions: settingsRow?.paymentInstructions ?? undefined,
      locale,
    },
    { businessId: user.businessId, entityType: "documents", entityId: row.id, actorId: user.id },
  );

  if (result.status === "failed") {
    return { status: "error", message: `That reminder could not be sent. ${result.error ?? ""}`.trim() };
  }

  await recordReminderSent({
    businessId: user.businessId,
    documentId: row.id,
    rule: null,
    summary: `Payment reminder sent manually to ${row.clientEmail} for ${row.number ?? row.id}.`,
    actorId: user.id,
  });

  refresh();

  return { status: "success", message: `Reminder sent to ${row.clientEmail}.` };
}
