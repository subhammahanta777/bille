"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { TextButton, TextLink, cn } from "@/components/ui";
import { deleteProductAction, setProductActiveAction } from "@/lib/products/actions";

/**
 * Per-row controls: edit, activate / deactivate, delete.
 *
 * Delete asks twice rather than opening a browser `confirm()` — the native
 * dialog is unstyleable and belongs to no design system. The second click
 * replaces the control in place with "Delete permanently · Cancel", which keeps
 * the whole interaction inside one table cell and inside the type ladder.
 *
 * Both mutations return a result object instead of throwing, so a refusal from
 * the RBAC guard lands as a readable line under the row rather than as the
 * route-level error boundary. The server action is still the authority: these
 * controls are only rendered for a caller who may use them, and the guard runs
 * again regardless.
 */
export interface ProductActionsProps {
  productId: string;
  name: string;
  isActive: boolean;
  /** Where to go after a successful delete. Omitted on the list view. */
  redirectAfterDelete?: string;
  /** Hidden on the edit page, where the link would point at the current page. */
  showEditLink?: boolean;
  className?: string;
}

export function ProductActions({
  productId,
  name,
  isActive,
  redirectAfterDelete,
  showEditLink = true,
  className,
}: ProductActionsProps) {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();
  const [confirming, setConfirming] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  function toggleActive() {
    setError(null);
    startTransition(async () => {
      const result = await setProductActiveAction(productId, !isActive);
      if (!result.ok) setError(result.message ?? "That change could not be saved.");
    });
  }

  function remove() {
    setError(null);
    startTransition(async () => {
      const result = await deleteProductAction(productId);
      if (!result.ok) {
        setError(result.message ?? "That item could not be deleted.");
        setConfirming(false);
        return;
      }
      setConfirming(false);
      if (redirectAfterDelete) router.push(redirectAfterDelete);
    });
  }

  return (
    <div className={cn("flex flex-col items-end gap-xxs", className)}>
      {confirming ? (
        <div className="flex flex-wrap items-center justify-end gap-sm">
          <span className="text-body text-ink-muted-80">Delete “{name}”?</span>
          <TextButton onClick={remove} disabled={pending} underline>
            {pending ? "Deleting…" : "Delete permanently"}
          </TextButton>
          <TextButton onClick={() => setConfirming(false)} disabled={pending}>
            Cancel
          </TextButton>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-end gap-sm">
          {showEditLink ? <TextLink href={`/products/${productId}`}>Edit</TextLink> : null}
          <TextButton onClick={toggleActive} disabled={pending}>
            {isActive ? "Deactivate" : "Activate"}
          </TextButton>
          <TextButton onClick={() => setConfirming(true)} disabled={pending}>
            Delete
          </TextButton>
        </div>
      )}

      {error ? (
        <p role="alert" className="text-caption-strong text-ink">
          <span aria-hidden="true">! </span>
          {error}
        </p>
      ) : null}
    </div>
  );
}
