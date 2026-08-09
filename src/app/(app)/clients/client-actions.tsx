"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { TextButton, TextLink, cn } from "@/components/ui";
import {
  archiveClientAction,
  deleteClientAction,
  restoreClientAction,
} from "@/lib/clients/actions";

/**
 * Per-client actions (§4.6 — "a client list view should display client name and
 * contact person with per-client actions").
 *
 * Deletion is confirmed *in place* rather than through `window.confirm` or a
 * modal: the design system has no dialog primitive, and inventing one for a
 * two-word question would fork the language. The row simply swaps to the
 * question and back.
 *
 * The buttons are a courtesy — `archiveClientAction`, `restoreClientAction` and
 * `deleteClientAction` each re-check `manage_clients` server-side, so hiding
 * them for an accountant is presentation, not protection.
 */
export interface ClientActionsProps {
  clientId: string;
  companyName: string;
  isArchived: boolean;
  /** False when documents, recurring invoices or expenses reference the client. */
  canDelete: boolean;
  /** False for a role without `manage_clients`; renders read-only links only. */
  canManage: boolean;
  /** "row" is the compact table cell; "detail" navigates away after a delete. */
  layout?: "row" | "detail";
}

export function ClientActions({
  clientId,
  companyName,
  isArchived,
  canDelete,
  canManage,
  layout = "row",
}: ClientActionsProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = (task: () => Promise<{ ok: boolean; message?: string }>, onSuccess?: () => void) => {
    setError(null);
    startTransition(async () => {
      const result = await task();
      if (result.ok) {
        onSuccess?.();
        return;
      }
      setError(result.message ?? "That did not work. Try again.");
      setConfirming(false);
    });
  };

  const wrapper = cn(
    "flex flex-col gap-xxs",
    layout === "row" ? "items-end text-caption" : "items-start",
  );

  return (
    <div className={wrapper}>
      <div className={cn("flex flex-wrap items-center gap-sm", layout === "row" && "justify-end")}>
        {layout === "row" ? (
          <TextLink href={`/clients/${clientId}`} className="text-caption">
            View
          </TextLink>
        ) : null}

        {canManage ? (
          <>
            <TextLink
              href={`/clients/${clientId}/edit`}
              className={layout === "row" ? "text-caption" : undefined}
            >
              Edit
            </TextLink>

            {confirming ? (
              <>
                <span
                  className={cn(
                    "text-ink",
                    layout === "row" ? "text-caption-strong" : "text-body-strong",
                  )}
                >
                  Delete {companyName} permanently?
                </span>
                <TextButton
                  className={layout === "row" ? "text-caption" : undefined}
                  disabled={pending}
                  onClick={() =>
                    run(
                      () => deleteClientAction(clientId),
                      () => {
                        setConfirming(false);
                        if (layout === "detail") router.replace("/clients");
                      },
                    )
                  }
                >
                  {pending ? "Deleting…" : "Yes, delete"}
                </TextButton>
                <TextButton
                  className={layout === "row" ? "text-caption" : undefined}
                  disabled={pending}
                  onClick={() => setConfirming(false)}
                >
                  Cancel
                </TextButton>
              </>
            ) : (
              <>
                <TextButton
                  className={layout === "row" ? "text-caption" : undefined}
                  disabled={pending}
                  onClick={() =>
                    run(() =>
                      isArchived ? restoreClientAction(clientId) : archiveClientAction(clientId),
                    )
                  }
                >
                  {pending ? "Saving…" : isArchived ? "Restore" : "Archive"}
                </TextButton>

                {canDelete ? (
                  <TextButton
                    className={layout === "row" ? "text-caption" : undefined}
                    disabled={pending}
                    onClick={() => setConfirming(true)}
                  >
                    Delete
                  </TextButton>
                ) : null}
              </>
            )}
          </>
        ) : null}
      </div>

      {error ? (
        <p
          role="alert"
          className={cn(
            "max-w-[52ch] text-caption-strong text-ink",
            layout === "row" && "text-right",
          )}
        >
          <span aria-hidden="true">! </span>
          {error}
        </p>
      ) : null}
    </div>
  );
}
