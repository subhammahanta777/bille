"use client";

import * as React from "react";
import { useActionState } from "react";

import type { ReminderRule } from "@/db/schema";
import { Button, Card, CardHeader, Checkbox, Input, Textarea } from "@/components/ui";
import { saveReminderSettingsAction } from "@/lib/reminders/actions";
import { emptyReminderState } from "@/lib/reminders/schema";
import { SaveRow, SettingsBanner } from "@/lib/settings/form-feedback";

export interface ReminderRulesFormProps {
  canEdit: boolean;
  remindersEnabled: boolean;
  rules: ReminderRule[];
  reminderSubjectTemplate: string;
  reminderBodyTemplate: string;
}

function offsetLabel(offsetDays: number): string {
  if (offsetDays === 0) return "on the due date";
  return offsetDays < 0 ? `${Math.abs(offsetDays)} day(s) before the due date` : `${offsetDays} day(s) after the due date`;
}

export function ReminderRulesForm({
  canEdit,
  remindersEnabled: initialEnabled,
  rules: initialRules,
  reminderSubjectTemplate,
  reminderBodyTemplate,
}: ReminderRulesFormProps) {
  const [formState, action, pending] = useActionState(saveReminderSettingsAction, emptyReminderState);
  const [enabled, setEnabled] = React.useState(initialEnabled);
  const [rules, setRules] = React.useState<ReminderRule[]>(initialRules);

  const updateRule = (index: number, patch: Partial<ReminderRule>) => {
    setRules((current) => current.map((rule, i) => (i === index ? { ...rule, ...patch } : rule)));
  };

  const removeRule = (index: number) => {
    setRules((current) => current.filter((_, i) => i !== index));
  };

  const addRule = () => {
    setRules((current) => [...current, { offsetDays: 0, enabled: true }]);
  };

  return (
    <Card>
      <CardHeader
        title="Reminder rules"
        description="One row per reminder. A negative offset sends before the due date, 0 sends on it, positive sends after."
      />

      <form action={action} className="mt-md flex flex-col gap-lg">
        <SettingsBanner state={formState} />
        <input type="hidden" name="rulesJson" value={JSON.stringify(rules)} />

        <fieldset disabled={!canEdit || pending} className="flex flex-col gap-lg">
          <Checkbox
            name="remindersEnabled"
            label="Send automatic payment reminders"
            hint="A daily job checks every unpaid and overdue invoice against the rules below."
            checked={enabled}
            onChange={(event) => setEnabled(event.target.checked)}
          />

          <div className="flex flex-col gap-sm">
            {rules.length === 0 ? (
              <p className="text-caption text-ink-muted-48">No rules yet — add one below.</p>
            ) : (
              rules.map((rule, index) => (
                <div
                  key={index}
                  className="grid grid-cols-1 items-end gap-sm border-b border-hairline pb-sm last:border-b-0 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto_auto]"
                >
                  <Input
                    label="Offset (days)"
                    type="number"
                    value={rule.offsetDays}
                    onChange={(event) => updateRule(index, { offsetDays: Number(event.target.value) || 0 })}
                  />
                  <p className="pb-[10px] text-caption text-ink-muted-48 sm:pb-0">
                    Sends {offsetLabel(rule.offsetDays)}.
                  </p>
                  <Checkbox
                    label="Active"
                    checked={rule.enabled}
                    onChange={(event) => updateRule(index, { enabled: event.target.checked })}
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="compact"
                    onClick={() => removeRule(index)}
                    className="h-fit"
                  >
                    Remove
                  </Button>
                </div>
              ))
            )}
            <div>
              <Button type="button" variant="secondary" size="compact" onClick={addRule}>
                Add rule
              </Button>
            </div>
          </div>

          <Textarea
            name="reminderSubjectTemplate"
            label="Subject line note"
            hint="For reference only — the subject is generated from the invoice's timing (e.g. “Reminder: Invoice INV-001 due 12 Aug”). This field is not yet wired into delivery."
            defaultValue={reminderSubjectTemplate}
          />

          <Textarea
            name="reminderBodyTemplate"
            label="Message"
            hint="Shown inside the reminder email. Tokens: {{businessName}} {{documentTypeLabel}} {{number}} {{clientContact}} {{total}} {{dueDate}}."
            rows={4}
            defaultValue={reminderBodyTemplate}
          />
        </fieldset>

        <SaveRow
          canEdit={canEdit}
          pending={pending}
          label="Save reminder settings"
          deniedMessage="Only the owner can change reminder settings."
        />
      </form>
    </Card>
  );
}
