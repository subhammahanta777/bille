import "server-only";

/**
 * The daily reminder evaluator (§5 — "automatic payment reminders, including
 * reminder timing and message content"). `evaluateAllReminders()` at the
 * bottom is what `/api/cron` calls once a day; `evaluateReminders()` itself is
 * a plain async function scoped to one business, so the integration suite
 * calls it directly without needing any scheduling machinery.
 *
 * Per rule, per document, exactly once: `isRuleDue` below is the whole
 * decision, kept pure and exported so it has its own unit test independent of
 * the database plumbing around it. The plumbing's own job is small — list
 * candidates, check the dedup record, send, record — and unit-tested with the
 * collaborators mocked in `evaluate.test.ts`.
 *
 * A rule fires on `diffDays >= rule.offsetDays`, not `===`. A daily job that
 * missed a day (the process was down, the cron tick did not land) still
 * catches up the next time it runs, because the dedup record — not the
 * calendar date — is what stops a rule firing twice. The trade-off: if the
 * evaluator is down for a week, every qualifying rule fires in the same run
 * once it comes back, rather than staying silent for the missed days.
 *
 * That catch-up property is load-bearing here, not incidental: this now runs
 * from an external cron hit rather than a resident worker, so a tick that is
 * late or missed entirely is an ordinary event rather than an incident.
 */

import { readSettingsRow } from "@/lib/email/settings-read";
import { queueEmail } from "@/lib/email/queue";
import { format as formatMoney } from "@/lib/money/money";
import { daysBetween, documentTypeLabel, formatDate, todayIso } from "@/lib/documents/types";
import { env } from "@/env";
import type { ReminderRule, Settings } from "@/db/schema";

import { listReminderCandidates, type ReminderCandidate } from "./candidates";
import { reminderAlreadySent, recordReminderSent } from "./log";
import { renderTemplateString } from "./template";
import { signPublicLinkToken } from "@/lib/public-links/token";

/** Pure trigger predicate — exported for its own unit test. */
export function isRuleDue(rule: ReminderRule, diffDays: number): boolean {
  return rule.enabled && diffDays >= rule.offsetDays;
}

/**
 * The link a *client* follows from a reminder — so it must be the public,
 * tokenized `/pay/[token]` page, not `/invoices/[id]`, which is the owner's
 * own authenticated route. Sending the recipient to the latter lands them on a
 * login wall for an account they do not have. `signPublicLinkToken` is a pure
 * signing call (no session, no row written), which is exactly what a background
 * reminder job can use.
 */
function viewUrlFor(documentId: string): string {
  const token = signPublicLinkToken(documentId, null);
  return `${env.APP_URL.replace(/\/+$/, "")}/pay/${token}`;
}

function messageFor(
  settingsRow: Settings,
  candidate: ReminderCandidate,
  locale: string,
): string | null {
  if (!settingsRow.reminderBodyTemplate) return null;
  return renderTemplateString(settingsRow.reminderBodyTemplate, {
    businessName: settingsRow.businessName ?? "",
    documentTypeLabel: documentTypeLabel("invoice"),
    number: candidate.number ?? "",
    clientContact: candidate.clientContact ?? candidate.clientName,
    total: formatMoney(candidate.amountDue, locale),
    dueDate: formatDate(candidate.dueDate),
  });
}

export interface ReminderEvaluationResult {
  /** Invoices examined (unpaid/overdue, with a due date and a client email). */
  candidates: number;
  /** Reminders actually sent this run. */
  sent: number;
  /** Rule matched but a reminder was already on record for it — the
   * double-send guard doing its job, not an error. */
  alreadySent: number;
}

export async function evaluateReminders(
  businessId: string,
  today: string = todayIso(),
): Promise<ReminderEvaluationResult> {
  const settingsRow = await readSettingsRow(businessId);
  const rules = (settingsRow?.reminderRules ?? []).filter((rule) => rule.enabled);

  if (!settingsRow || !settingsRow.remindersEnabled || rules.length === 0) {
    return { candidates: 0, sent: 0, alreadySent: 0 };
  }

  const candidates = await listReminderCandidates(businessId);
  const locale = settingsRow.defaultLocale ?? "en-GB";

  let sent = 0;
  let alreadySent = 0;

  for (const candidate of candidates) {
    const diffDays = daysBetween(candidate.dueDate, today);

    for (const rule of rules) {
      if (!isRuleDue(rule, diffDays)) continue;

      if (await reminderAlreadySent(businessId, candidate.id, rule.offsetDays)) {
        alreadySent += 1;
        continue;
      }

      const delivery = await queueEmail(
        "payment_reminder",
        { address: candidate.clientEmail, name: candidate.clientContact ?? candidate.clientName },
        {
          documentTypeLabel: documentTypeLabel("invoice"),
          documentNumber: candidate.number ?? "—",
          clientName: candidate.clientContact ?? candidate.clientName,
          dueDate: candidate.dueDate,
          amountDue: candidate.amountDue,
          daysOverdue: diffDays,
          viewUrl: viewUrlFor(candidate.id),
          message: messageFor(settingsRow, candidate, locale),
          paymentInstructions: settingsRow.paymentInstructions ?? undefined,
          locale,
        },
        { businessId, entityType: "documents", entityId: candidate.id },
      );
      if (delivery.status === "failed") {
        console.error(`Payment reminder for ${candidate.id} could not be sent: ${delivery.error ?? "unknown error"}`);
        continue;
      }

      await recordReminderSent({
        businessId,
        documentId: candidate.id,
        rule,
        summary: `Payment reminder (${rule.offsetDays >= 0 ? `+${rule.offsetDays}` : rule.offsetDays}d) sent to ${candidate.clientEmail} for ${candidate.number ?? candidate.id}.`,
        actorId: null,
      });

      sent += 1;
    }
  }

  return { candidates: candidates.length, sent, alreadySent };
}

/** What one full sweep across every business did. */
export interface ReminderSweepResult {
  businesses: number;
  candidates: number;
  sent: number;
  alreadySent: number;
}

/**
 * Runs `evaluateReminders()` for every business. This is the whole of what
 * `./queue.ts`'s BullMQ worker used to do around it, minus the queue —
 * `/api/cron` calls this directly on its daily tick.
 *
 * One business failing does not stop the rest: a broken SMTP config or a
 * malformed rule set belongs to one tenant, and the other tenants' reminders
 * still need to go out.
 */
export async function evaluateAllReminders(): Promise<ReminderSweepResult> {
  const { db } = await import("@/db/client");
  const { businesses } = await import("@/db/schema");

  const summary: ReminderSweepResult = { businesses: 0, candidates: 0, sent: 0, alreadySent: 0 };

  for (const { id } of await db.select({ id: businesses.id }).from(businesses)) {
    summary.businesses += 1;
    try {
      const result = await evaluateReminders(id);
      summary.candidates += result.candidates;
      summary.sent += result.sent;
      summary.alreadySent += result.alreadySent;
    } catch (error) {
      console.error(`Reminder evaluation failed for business ${id}:`, error);
    }
  }

  return summary;
}
