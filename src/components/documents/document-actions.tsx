"use client";

import * as React from "react";
import { useTransition } from "react";

import { Button, ButtonLink, TextButton } from "@/components/ui";
import { documentHref } from "@/lib/clients/format";
import {
  cancelDocumentAction,
  convertDocumentAction,
  deleteDocumentAction,
  duplicateDocumentAction,
  issueDocumentAction,
  markPaidAction,
  setEstimateOutcomeAction,
} from "@/lib/documents/actions";
import type { DocumentStatus, DocumentType } from "@/lib/documents/types";
import { createPublicLinkAction } from "@/lib/public-links/actions";

/**
 * The status controls on a document (§4.2 — "save, edit, duplicate, send,
 * download as PDF, and mark invoices as paid").
 *
 * Which buttons appear is a courtesy: every action re-checks its own permission
 * server-side, so hiding "mark as paid" from an accountant is presentation and
 * the guard is the control. Destructive choices confirm inline rather than
 * through `window.confirm` — the design system has no dialog primitive and one
 * would not be invented for a two-word question.
 */
export interface DocumentActionsProps {
  documentId: string;
  documentType: DocumentType;
  status: DocumentStatus;
  hasClient: boolean;
  /** Zero once the document is settled. */
  outstandingMinorUnits: number;
  can: {
    edit: boolean;
    send: boolean;
    delete: boolean;
    payments: boolean;
    create: boolean;
  };
}

export function DocumentActions({
  documentId,
  documentType,
  status,
  hasClient,
  outstandingMinorUnits,
  can,
}: DocumentActionsProps) {
  const [pending, startTransition] = useTransition();
  const [confirmingDelete, setConfirmingDelete] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [publicUrl, setPublicUrl] = React.useState<string | null>(null);

  const run = (task: () => Promise<void>) => {
    setError(null);
    startTransition(async () => {
      try {
        await task();
      } catch (cause) {
        // A redirect from a Server Action arrives here as a thrown control
        // signal; re-throwing keeps navigation working while real failures
        // still surface as a message.
        if (isRedirectSignal(cause)) throw cause;
        setError(cause instanceof Error ? cause.message : "That did not work. Try again.");
      }
    });
  };

  const isDraft = status === "draft";
  const isEstimate = documentType === "estimate" || documentType === "pro_forma";
  const settled = status === "paid" || status === "cancelled";

  return (
    <div className="flex flex-col items-end gap-xs">
      <div className="flex flex-wrap items-center justify-end gap-sm">
        {isDraft && can.send ? (
          <Button
            size="compact"
            disabled={pending || !hasClient}
            onClick={() => run(() => issueDocumentAction(documentId))}
          >
            {pending ? "Working…" : "Issue and number"}
          </Button>
        ) : null}

        {can.send && hasClient && status !== "cancelled" && status !== "declined" ? (
          <ButtonLink
            href={`${documentHref(documentType, documentId)}/send`}
            size="compact"
            variant="secondary"
          >
            {isDraft ? "Send…" : "Resend…"}
          </ButtonLink>
        ) : null}

        <ButtonLink
          href={`/api/documents/${documentId}/pdf`}
          size="compact"
          variant="secondary"
          prefetch={false}
        >
          Download PDF
        </ButtonLink>

        {!isDraft && !settled && can.send ? (
          <Button
            size="compact"
            variant="secondary"
            disabled={pending}
            onClick={() => {
              setError(null);
              startTransition(async () => {
                const result = await createPublicLinkAction(documentId, 30);
                if (result.ok) setPublicUrl(result.url);
                else setError(result.message);
              });
            }}
          >
            Create public link
          </Button>
        ) : null}

        {!isDraft && !settled && !isEstimate && can.payments && outstandingMinorUnits > 0 ? (
          <Button
            size="compact"
            variant="secondary"
            disabled={pending}
            onClick={() => run(() => markPaidAction(documentId))}
          >
            Mark as paid
          </Button>
        ) : null}

        {isEstimate && !isDraft && status !== "accepted" && status !== "declined" && can.edit ? (
          <>
            <Button
              size="compact"
              variant="secondary"
              disabled={pending}
              onClick={() => run(() => setEstimateOutcomeAction(documentId, "accepted"))}
            >
              Mark accepted
            </Button>
            <TextButton
              disabled={pending}
              onClick={() => run(() => setEstimateOutcomeAction(documentId, "declined"))}
            >
              Declined
            </TextButton>
          </>
        ) : null}

        {isEstimate && status === "accepted" && can.create ? (
          <Button
            size="compact"
            disabled={pending}
            onClick={() => run(() => convertDocumentAction(documentId, "invoice"))}
          >
            Convert to invoice
          </Button>
        ) : null}

        {can.create ? (
          <TextButton
            disabled={pending}
            onClick={() => run(() => duplicateDocumentAction(documentId))}
          >
            Duplicate
          </TextButton>
        ) : null}

        {!isDraft && !settled && can.edit ? (
          <TextButton disabled={pending} onClick={() => run(() => cancelDocumentAction(documentId))}>
            Cancel document
          </TextButton>
        ) : null}

        {isDraft && can.delete ? (
          confirmingDelete ? (
            <span className="flex items-center gap-sm">
              <Button
                size="compact"
                variant="darkUtility"
                disabled={pending}
                onClick={() => run(() => deleteDocumentAction(documentId))}
              >
                Delete permanently
              </Button>
              <TextButton onClick={() => setConfirmingDelete(false)}>Keep it</TextButton>
            </span>
          ) : (
            <TextButton onClick={() => setConfirmingDelete(true)}>Delete draft</TextButton>
          )
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="max-w-[52ch] text-right text-caption-strong text-ink">
          <span aria-hidden="true">! </span>
          {error}
        </p>
      ) : null}
      {publicUrl ? (
        <p role="status" className="max-w-[64ch] break-all text-right text-caption text-ink-muted-80">
          Public link (expires in 30 days):{" "}
          <a className="text-link underline" href={publicUrl} target="_blank" rel="noreferrer">
            {publicUrl}
          </a>
        </p>
      ) : null}
    </div>
  );
}

/** Next signals navigation by throwing; that is not an error to display. */
function isRedirectSignal(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    typeof (error as { digest?: unknown }).digest === "string" &&
    (error as { digest: string }).digest.startsWith("NEXT_REDIRECT")
  );
}
