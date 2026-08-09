import type { Metadata } from "next";

import { PageHeader, TextLink } from "@/components/ui";
import { currentUserCan, requireUser } from "@/lib/auth";
import { getSettings, getReminderRules } from "@/lib/settings/queries";

import { ReminderRulesForm } from "./reminder-rules-form";

export const metadata: Metadata = {
  title: "Payment reminders",
  description: "Configurable reminder timing and message content for unpaid invoices (§5).",
};

export const dynamic = "force-dynamic";

/**
 * `/settings/reminders` — §5's "client communication settings, such as
 * message templates and automatic payment reminders, including reminder
 * timing and message content".
 *
 * Not yet linked from `/settings` or the main nav — both files belong to
 * another build wave. Reachable by URL until a link is added; see this
 * task's reported blockers.
 */
export default async function ReminderSettingsPage() {
  await requireUser();

  const [settings, rules, canEdit] = await Promise.all([
    getSettings(),
    getReminderRules(),
    currentUserCan("manage_settings"),
  ]);

  return (
    <>
      <PageHeader
        eyebrow={
          <TextLink href="/settings" className="text-caption">
            ← Settings
          </TextLink>
        }
        title="Payment reminders"
        subtitle="When to remind a client about an unpaid invoice, and what the reminder says."
      />

      <ReminderRulesForm
        canEdit={canEdit}
        remindersEnabled={settings?.remindersEnabled ?? false}
        rules={rules}
        reminderSubjectTemplate={settings?.reminderSubjectTemplate ?? ""}
        reminderBodyTemplate={settings?.reminderBodyTemplate ?? ""}
      />
    </>
  );
}
