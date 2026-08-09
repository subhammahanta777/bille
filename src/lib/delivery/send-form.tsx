"use client";

import { useActionState } from "react";

import { Button, Input, TextLink, Textarea } from "@/components/ui";

import { sendDocumentAction } from "./actions";
import { emptySendDocumentFormState } from "./schema";

export interface SendDocumentFormProps {
  documentId: string;
  defaultSubject: string;
  defaultBody: string;
  backHref: string;
}

/**
 * The compose form behind `/invoices/:id/send` and `/documents/:id/send`.
 *
 * Subject and body start from the settings-configured templates (already
 * token-substituted server-side) and are freely editable before sending — the
 * preview panel next to this form shows the branded email those two fields
 * feed into.
 */
export function SendDocumentForm({
  documentId,
  defaultSubject,
  defaultBody,
  backHref,
}: SendDocumentFormProps) {
  const [state, formAction, pending] = useActionState(sendDocumentAction, emptySendDocumentFormState);
  const errors = state.fieldErrors ?? {};

  return (
    <form action={formAction} className="mt-md flex flex-col gap-md">
      <input type="hidden" name="documentId" value={documentId} />

      {state.message ? (
        <p
          role="alert"
          className="rounded-sm border border-hairline bg-canvas-parchment px-sm py-xs text-caption-strong text-ink"
        >
          {state.status === "error" ? <span aria-hidden="true">! </span> : null}
          {state.message}
        </p>
      ) : null}

      <Input
        name="subject"
        label="Subject"
        required
        maxLength={200}
        defaultValue={defaultSubject}
        error={errors.subject}
      />
      <Textarea
        name="body"
        label="Message"
        required
        rows={11}
        maxLength={4000}
        defaultValue={defaultBody}
        error={errors.body}
        hint="Shown to the client above the document details, and in the plain-text copy of the email."
      />

      <div className="flex items-center gap-md">
        <Button type="submit" disabled={pending}>
          {pending ? "Sending…" : "Send"}
        </Button>
        <TextLink href={backHref}>Cancel</TextLink>
      </div>
    </form>
  );
}
