"use client";

import { useActionState } from "react";

import { Button } from "@/components/ui";

import { sendReminderNowAction } from "./actions";
import { emptyReminderState } from "./schema";

export function SendReminderNowButton({ documentId }: { documentId: string }) {
  const [state, action, pending] = useActionState(sendReminderNowAction, emptyReminderState);

  return (
    <form action={action} className="flex flex-col items-end gap-xxs">
      <input type="hidden" name="documentId" value={documentId} />
      <Button type="submit" variant="secondary" size="compact" disabled={pending}>
        {pending ? "Sending…" : "Send reminder now"}
      </Button>
      {state.message ? (
        <p role="status" className="text-caption text-ink-muted-80">
          {state.status === "error" ? <span aria-hidden="true">! </span> : null}
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
