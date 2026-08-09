"use client";

import * as React from "react";
import { useActionState } from "react";

import { Button, TextLink } from "@/components/ui";
import {
  deleteDocumentAttachmentAction,
  uploadDocumentAttachmentAction,
} from "@/lib/documents/actions";
import { ATTACHMENT_ACCEPT_ATTRIBUTE, formatBytes } from "@/lib/documents/attachments";
import { emptyAttachmentFormState } from "@/lib/documents/schema";
import type { DocumentAttachmentView } from "@/lib/documents/queries";

/**
 * Image attachments on a document (§4.2). Served through
 * `/documents/attachments/[id]`, an authenticated route — the file is never
 * reachable by URL alone.
 */
export function AttachmentPanel({
  documentId,
  attachments,
  canManage,
}: {
  documentId: string;
  attachments: readonly DocumentAttachmentView[];
  canManage: boolean;
}) {
  return (
    <div className="flex flex-col gap-md">
      {attachments.length === 0 ? (
        <p className="text-body text-ink-muted-80">No images attached yet.</p>
      ) : (
        <ul className="flex flex-col">
          {attachments.map((attachment) => (
            <AttachmentRow key={attachment.id} attachment={attachment} canManage={canManage} />
          ))}
        </ul>
      )}

      {canManage ? <UploadForm documentId={documentId} /> : null}
    </div>
  );
}

function AttachmentRow({
  attachment,
  canManage,
}: {
  attachment: DocumentAttachmentView;
  canManage: boolean;
}) {
  const [state, formAction, pending] = useActionState(
    deleteDocumentAttachmentAction,
    emptyAttachmentFormState,
  );

  return (
    <li className="flex flex-wrap items-center justify-between gap-sm border-b border-hairline py-sm last:border-b-0">
      <div className="min-w-0">
        <TextLink href={`/documents/attachments/${attachment.id}`} external>
          {attachment.originalFilename}
        </TextLink>
        <p className="mt-xxs text-caption text-ink-muted-80">
          {formatBytes(attachment.byteSize)} · {attachment.mimeType}
        </p>
        {state.message ? (
          <p role="alert" className="mt-xxs text-caption-strong text-ink">
            <span aria-hidden="true">! </span>
            {state.message}
          </p>
        ) : null}
      </div>

      {canManage ? (
        <form action={formAction}>
          <input type="hidden" name="attachmentId" value={attachment.id} />
          <Button type="submit" variant="pearl" size="compact" disabled={pending}>
            {pending ? "Removing…" : "Remove"}
          </Button>
        </form>
      ) : null}
    </li>
  );
}

function UploadForm({ documentId }: { documentId: string }) {
  const [state, formAction, pending] = useActionState(
    uploadDocumentAttachmentAction,
    emptyAttachmentFormState,
  );
  const fileRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (state.status === "success" && fileRef.current) fileRef.current.value = "";
  }, [state]);

  return (
    <form action={formAction} className="flex flex-col gap-xs border-t border-hairline pt-md">
      <input type="hidden" name="documentId" value={documentId} />
      <label htmlFor="attachment" className="text-caption-strong text-ink">
        Attach an image
      </label>
      <div className="flex flex-wrap items-center gap-sm">
        <input
          ref={fileRef}
          id="attachment"
          name="attachment"
          type="file"
          accept={ATTACHMENT_ACCEPT_ATTRIBUTE}
          className="text-body text-ink"
        />
        <Button type="submit" variant="pearl" size="compact" disabled={pending}>
          {pending ? "Uploading…" : "Upload"}
        </Button>
      </div>
      {state.message ? (
        <p
          role="alert"
          className={
            state.status === "error" ? "text-caption-strong text-ink" : "text-caption text-ink-muted-80"
          }
        >
          {state.status === "error" ? <span aria-hidden="true">! </span> : null}
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
