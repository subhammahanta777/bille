"use client";

import * as React from "react";
import { useActionState } from "react";

import { Button, TextButton } from "@/components/ui";
import { deleteExpenseAction } from "@/lib/expenses/actions";
import { emptyExpenseActionState } from "@/lib/expenses/form-schema";

/**
 * Delete, behind an inline confirmation.
 *
 * Inline rather than `window.confirm` so the warning is part of the page and
 * wears the system's type ladder. Deleting an expense also removes its receipt
 * files, which is worth saying before the click, not after.
 */
export function DeleteExpense({ expenseId }: { expenseId: string }) {
  const [state, formAction, pending] = useActionState(
    deleteExpenseAction,
    emptyExpenseActionState,
  );
  const [confirming, setConfirming] = React.useState(false);

  if (!confirming) {
    return (
      <div>
        <TextButton onClick={() => setConfirming(true)}>Delete this expense</TextButton>
        {state.message ? (
          <p role="alert" className="mt-xs text-caption-strong text-ink">
            <span aria-hidden="true">! </span>
            {state.message}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <form action={formAction} className="flex flex-col gap-sm">
      <input type="hidden" name="id" value={expenseId} />

      <p className="text-body text-ink">
        Delete this expense and any receipt attached to it? This cannot be undone.
      </p>

      {state.message ? (
        <p role="alert" className="text-caption-strong text-ink">
          <span aria-hidden="true">! </span>
          {state.message}
        </p>
      ) : null}

      <div className="flex items-center gap-sm">
        <Button type="submit" variant="darkUtility" size="compact" disabled={pending}>
          {pending ? "Deleting…" : "Delete permanently"}
        </Button>
        <TextButton type="button" onClick={() => setConfirming(false)}>
          Keep it
        </TextButton>
      </div>
    </form>
  );
}
