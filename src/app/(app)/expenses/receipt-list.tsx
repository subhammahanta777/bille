"use client";

import { useActionState } from "react";

import { Button, TextLink } from "@/components/ui";
import { deleteReceiptAction } from "@/lib/expenses/actions";
import { emptyExpenseActionState } from "@/lib/expenses/form-schema";
import { formatBytes } from "@/lib/expenses/receipts";
import type { ExpenseReceipt } from "@/lib/expenses/queries";

/**
 * Receipts attached to an expense.
 *
 * The link points at `/expenses/receipts/<attachment id>`, a route handler that
 * checks the session and streams the bytes. The filesystem path never leaves
 * the server — the attachment id is the only handle a page ever holds.
 */
export function ReceiptList({
  receipts,
  canManage,
}: {
  receipts: readonly ExpenseReceipt[];
  canManage: boolean;
}) {
  if (receipts.length === 0) {
    return (
      <p className="text-body text-ink-muted-80">
        No receipt attached. Add one with the field above — it is stored outside the web root
        and only ever served to a signed-in user.
      </p>
    );
  }

  return (
    <ul className="flex flex-col">
      {receipts.map((receipt) => (
        <ReceiptRow key={receipt.id} receipt={receipt} canManage={canManage} />
      ))}
    </ul>
  );
}

function ReceiptRow({ receipt, canManage }: { receipt: ExpenseReceipt; canManage: boolean }) {
  const [state, formAction, pending] = useActionState(
    deleteReceiptAction,
    emptyExpenseActionState,
  );

  return (
    <li className="flex flex-wrap items-center justify-between gap-sm border-b border-hairline py-sm last:border-b-0">
      <div className="min-w-0">
        <TextLink href={`/expenses/receipts/${receipt.id}`} external>
          {receipt.originalFilename}
        </TextLink>
        <p className="mt-xxs text-caption text-ink-muted-80">
          {formatBytes(receipt.byteSize)} · {receipt.mimeType}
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
          <input type="hidden" name="attachmentId" value={receipt.id} />
          <Button type="submit" variant="pearl" size="compact" disabled={pending}>
            {pending ? "Removing…" : "Remove"}
          </Button>
        </form>
      ) : null}
    </li>
  );
}
