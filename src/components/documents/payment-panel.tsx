"use client";

import * as React from "react";
import { useActionState, useTransition } from "react";

import { Button, Input, Select, TextButton } from "@/components/ui";
import { deletePaymentAction, recordPaymentAction } from "@/lib/documents/actions";
import { emptyPaymentFormState } from "@/lib/documents/schema";
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS, todayIso } from "@/lib/documents/types";

/**
 * Record a payment against a document (§4.2's paid/unpaid tracking).
 *
 * The amount is typed in **major** units and converted once, server-side, by
 * `fromMajor` — the browser never does money arithmetic and never sends minor
 * units it computed itself. Recording a payment re-derives the document status
 * from the ledger, so "paid" always means "the payments add up to the total".
 */
export interface PaymentPanelProps {
  documentId: string;
  /** Pre-fills the amount field with what is still owed, in major units. */
  outstandingMajor: string;
  currency: string;
}

export function PaymentPanel({ documentId, outstandingMajor, currency }: PaymentPanelProps) {
  const [state, formAction, pending] = useActionState(recordPaymentAction, emptyPaymentFormState);

  return (
    <form action={formAction} className="flex flex-col gap-md">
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

      <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
        <Input
          name="amount"
          label={`Amount received (${currency})`}
          required
          inputMode="decimal"
          autoComplete="off"
          defaultValue={outstandingMajor}
          key={outstandingMajor}
        />
        <Input name="paidAt" type="date" label="Date received" required defaultValue={todayIso()} />
        <Select
          name="method"
          label="Method"
          defaultValue="bank_transfer"
          options={PAYMENT_METHODS.map((method) => ({
            value: method,
            label: PAYMENT_METHOD_LABELS[method],
          }))}
        />
        <Input name="reference" label="Reference" maxLength={120} autoComplete="off" />
      </div>

      <div>
        <Button type="submit" size="compact" disabled={pending}>
          {pending ? "Recording…" : "Record payment"}
        </Button>
      </div>
    </form>
  );
}

/** Remove a payment. The document's status is re-derived from what remains. */
export function DeletePaymentButton({ paymentId }: { paymentId: string }) {
  const [pending, startTransition] = useTransition();
  const [confirming, setConfirming] = React.useState(false);

  if (!confirming) {
    return <TextButton onClick={() => setConfirming(true)}>Remove</TextButton>;
  }

  return (
    <span className="flex items-center gap-xs">
      <TextButton
        disabled={pending}
        onClick={() => startTransition(async () => deletePaymentAction(paymentId))}
      >
        {pending ? "Removing…" : "Confirm"}
      </TextButton>
      <TextButton onClick={() => setConfirming(false)}>Keep</TextButton>
    </span>
  );
}
