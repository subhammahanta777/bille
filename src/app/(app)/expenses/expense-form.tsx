"use client";

import * as React from "react";
import { useActionState } from "react";

import { Button, Checkbox, Field, Input, Select, Textarea, TextLink } from "@/components/ui";
import { saveExpenseAction } from "@/lib/expenses/actions";
import {
  EXPENSE_CATEGORY_SUGGESTIONS,
  EXPENSE_CURRENCIES,
  EXPENSE_PAYMENT_METHODS,
  TAX_RATE_SUGGESTIONS,
} from "@/lib/expenses/constants";
import {
  emptyExpenseFormState,
  type ExpenseFormValues,
} from "@/lib/expenses/form-schema";
import {
  RECEIPT_ACCEPT_ATTRIBUTE,
  RECEIPT_TYPES_DESCRIPTION,
  MAX_RECEIPT_BYTES,
  formatBytes,
} from "@/lib/expenses/receipts";
import type { ExpenseTaxMode } from "@/lib/expenses/amounts";

export interface ExpenseFormProps {
  /** Empty for a new expense; the row id when editing. */
  expenseId?: string;
  initialValues: ExpenseFormValues;
  clients: readonly { id: string; companyName: string }[];
  /** Rendered read-only for a role that may view but not change expenses. */
  readOnly?: boolean;
  submitLabel: string;
}

/**
 * The expense editor.
 *
 * Built entirely from the design-system primitives — every label, hint and
 * error slot is `Field`'s, so validation renders as the system's ink-weight
 * escalation rather than as colour.
 *
 * Two things worth knowing:
 *
 *  - **No `encType`.** React sets the multipart encoding itself when a form
 *    with a function `action` carries a file; setting it by hand is a warning.
 *  - **Tax has two modes.** A rate is the normal case, but plenty of receipts
 *    print only a tax figure, and forcing that through a percentage would
 *    either lose pennies or invent a rate the receipt does not show. The mode
 *    lives in client state so the irrelevant control is never on screen.
 */
export function ExpenseForm({
  expenseId,
  initialValues,
  clients,
  readOnly = false,
  submitLabel,
}: ExpenseFormProps) {
  const [state, formAction, pending] = useActionState(saveExpenseAction, emptyExpenseFormState);

  // The submitted values win after a rejected save, so nothing typed is lost.
  const values = state.values ?? initialValues;
  const errors = state.fieldErrors ?? {};

  const [taxMode, setTaxMode] = React.useState<ExpenseTaxMode>(initialValues.taxMode);

  /*
   * Clear the file picker once its file has been stored. The input is
   * uncontrolled, so without this the same receipt would be attached a second
   * time by the next "Save changes" — the file is still sitting in the control.
   * `state` is a fresh object per submission, so this runs once per save.
   */
  const receiptRef = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    if (state.status === "success" && receiptRef.current) receiptRef.current.value = "";
  }, [state]);

  const currencyOptions = React.useMemo(() => {
    const known = EXPENSE_CURRENCIES.map((currency) => ({
      value: currency.code,
      label: currency.label,
    }));
    const current = initialValues.currency;
    return known.some((option) => option.value === current)
      ? known
      : [{ value: current, label: current }, ...known];
  }, [initialValues.currency]);

  /*
   * Fixed ids rather than `useId()`: these are `<datalist>` targets, one editor
   * renders per page, and a stable id is easier to reason about than React 19's
   * generated one.
   */
  const categoryListId = "expense-category-suggestions";
  const taxRateListId = "expense-tax-rate-suggestions";

  return (
    <form action={formAction} className="flex flex-col gap-lg">
      <input type="hidden" name="id" value={expenseId ?? ""} />

      {state.message ? (
        <p
          role="alert"
          className={
            state.status === "success"
              ? "rounded-sm border border-hairline bg-canvas-parchment px-sm py-xs text-caption-strong text-ink"
              : "rounded-sm border border-ink bg-canvas-parchment px-sm py-xs text-caption-strong text-ink"
          }
        >
          {state.status === "success" ? null : <span aria-hidden="true">! </span>}
          {state.message}
        </p>
      ) : null}

      <fieldset disabled={readOnly || pending} className="flex flex-col gap-lg">
        <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
          <Input
            name="vendor"
            label="Vendor"
            required
            maxLength={200}
            autoComplete="off"
            defaultValue={values.vendor}
            error={errors.vendor}
            containerClassName="sm:col-span-2"
          />

          <Input
            name="expenseDate"
            type="date"
            label="Date"
            required
            defaultValue={values.expenseDate}
            error={errors.expenseDate}
          />

          <Input
            name="category"
            label="Category"
            list={categoryListId}
            maxLength={80}
            autoComplete="off"
            placeholder="Travel, Software, Office…"
            defaultValue={values.category}
            error={errors.category}
            hint="Free text — the list is only a suggestion."
          />
          <datalist id={categoryListId}>
            {EXPENSE_CATEGORY_SUGGESTIONS.map((category) => (
              <option key={category} value={category} />
            ))}
          </datalist>

          <Input
            name="amount"
            label="Amount, net of tax"
            required
            inputMode="decimal"
            autoComplete="off"
            placeholder="0.00"
            defaultValue={values.amount}
            error={errors.amount}
          />

          <Select
            name="currency"
            label="Currency"
            required
            defaultValue={values.currency}
            options={currencyOptions}
            error={errors.currency}
          />

          <Select
            name="taxMode"
            label="Tax recorded as"
            value={taxMode}
            onChange={(event) => setTaxMode(event.target.value === "amount" ? "amount" : "rate")}
            options={[
              { value: "rate", label: "A rate (%)" },
              { value: "amount", label: "An amount" },
            ]}
          />

          {/*
            The `key` matters: both branches render an `Input` in the same slot,
            and without distinct keys React reuses the DOM node — the value
            typed as a rate would survive into the amount field, because
            `defaultValue` is not reapplied to an existing input.
          */}
          {taxMode === "rate" ? (
            <Input
              key="taxRatePercent"
              name="taxRatePercent"
              label="Tax rate"
              inputMode="decimal"
              autoComplete="off"
              list={taxRateListId}
              defaultValue={values.taxRatePercent}
              error={errors.taxRatePercent}
              hint="Percent. Tax is calculated with the same engine invoices use."
            />
          ) : (
            <Input
              key="taxAmount"
              name="taxAmount"
              label="Tax amount"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.00"
              defaultValue={values.taxAmount}
              error={errors.taxAmount}
              hint="Take this straight off the receipt."
            />
          )}
          <datalist id={taxRateListId}>
            {TAX_RATE_SUGGESTIONS.map((rate) => (
              <option key={rate} value={rate} />
            ))}
          </datalist>

          {/*
            The unused half of the tax pair still has to reach the server: the
            schema reads whichever field the mode names, and a missing input
            would otherwise fall back to a default the user never saw.
          */}
          <input
            type="hidden"
            name={taxMode === "rate" ? "taxAmount" : "taxRatePercent"}
            value={taxMode === "rate" ? values.taxAmount || "0" : values.taxRatePercent || "0"}
          />

          <Select
            name="paymentMethod"
            label="Paid by"
            placeholder="Not recorded"
            defaultValue={values.paymentMethod}
            options={EXPENSE_PAYMENT_METHODS.map((method) => ({
              value: method.value,
              label: method.label,
            }))}
            error={errors.paymentMethod}
          />

          <Input
            name="reference"
            label="Reference"
            maxLength={120}
            autoComplete="off"
            placeholder="Invoice or transaction number"
            defaultValue={values.reference}
            error={errors.reference}
          />

          <Select
            name="clientId"
            label="Attributed to client"
            placeholder="Not attributed"
            defaultValue={values.clientId}
            options={clients.map((client) => ({
              value: client.id,
              label: client.companyName,
            }))}
            error={errors.clientId}
            hint="For costs you intend to rebill."
          />

          <div className="flex items-end">
            <Checkbox
              name="isBillable"
              label="Rebillable to the client"
              defaultChecked={values.isBillable}
              containerClassName="pb-[9px]"
            />
          </div>

          <Textarea
            name="description"
            label="Description"
            rows={3}
            maxLength={2000}
            defaultValue={values.description}
            error={errors.description}
            containerClassName="sm:col-span-2"
          />

          <Textarea
            name="notes"
            label="Notes"
            rows={2}
            maxLength={2000}
            defaultValue={values.notes}
            error={errors.notes}
            hint="Internal only — never printed on a document."
            containerClassName="sm:col-span-2"
          />

          <Field
            label="Attach a receipt"
            htmlFor="receipt"
            hintId="receipt-hint"
            errorId="receipt-error"
            hint={`${RECEIPT_TYPES_DESCRIPTION}, up to ${formatBytes(MAX_RECEIPT_BYTES)}. Stored privately and only served to signed-in users.`}
            error={errors.receipt}
            className="sm:col-span-2"
          >
            <input
              ref={receiptRef}
              id="receipt"
              name="receipt"
              type="file"
              accept={RECEIPT_ACCEPT_ATTRIBUTE}
              aria-invalid={errors.receipt ? true : undefined}
              aria-describedby={errors.receipt ? "receipt-error" : "receipt-hint"}
              className="w-full rounded-sm border border-hairline bg-canvas px-sm py-[9px] text-ink file:mr-sm file:cursor-pointer file:rounded-pill file:border-0 file:bg-primary file:px-[16px] file:py-[7px] file:text-button-utility file:text-on-primary disabled:cursor-not-allowed disabled:bg-canvas-parchment disabled:text-ink-muted-48"
            />
          </Field>
        </div>
      </fieldset>

      {readOnly ? (
        <p className="text-caption text-ink-muted-80">
          Your account can view expenses but not change them.
        </p>
      ) : (
        <div className="flex items-center gap-md">
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : submitLabel}
          </Button>
          <TextLink href="/expenses">Cancel</TextLink>
        </div>
      )}
    </form>
  );
}
