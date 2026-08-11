"use client";

import * as React from "react";
import { useTransition } from "react";

import { Button, TextButton } from "@/components/ui";
import {
  generateDueInvoices,
  generateRecurringNowAction,
  setRecurringActiveAction,
} from "@/lib/recurring/actions";

/**
 * The controls on the recurring list.
 *
 * Generation is a real write — it creates a draft invoice from the template,
 * numbers it if the definition auto-sends, and advances the schedule — so the
 * button reports what happened rather than silently reloading. Each action
 * re-checks `create_document` / `edit_document` server-side.
 */
export function RunDueButton() {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = React.useState<string | null>(null);

  return (
    <div className="flex flex-col items-end gap-xxs">
      <Button
        size="compact"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await generateDueInvoices();
            setMessage(result.message);
          })
        }
      >
        {pending ? "Generating…" : "Generate what is due"}
      </Button>
      {message ? (
        <p aria-live="polite" className="text-caption text-ink-muted-80">
          {message}
        </p>
      ) : null}
    </div>
  );
}

export function RecurringRowActions({
  recurringInvoiceId,
  isActive,
}: {
  recurringInvoiceId: string;
  isActive: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = React.useState<string | null>(null);

  return (
    <span className="flex flex-col items-end gap-xxs">
      <span className="flex items-center gap-sm">
        <TextButton
          className="text-caption"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              // The action returns its own failure message rather than
              // throwing, but a rejection that escapes a transition still
              // reaches the error boundary and replaces the whole page — which
              // is what this row's button did in production. One row's action
              // failing must never cost the page.
              try {
                const result = await generateRecurringNowAction(recurringInvoiceId);
                setMessage(result.message);
              } catch {
                setMessage("That could not be generated. Nothing was saved or sent.");
              }
            })
          }
        >
          Generate now
        </TextButton>
        <TextButton
          className="text-caption"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              try {
                await setRecurringActiveAction(recurringInvoiceId, !isActive);
                setMessage(isActive ? "Paused." : "Resumed.");
              } catch {
                setMessage("That could not be changed. Nothing was saved.");
              }
            })
          }
        >
          {isActive ? "Pause" : "Resume"}
        </TextButton>
      </span>
      {message ? (
        <span aria-live="polite" className="text-caption text-ink-muted-48">
          {message}
        </span>
      ) : null}
    </span>
  );
}
