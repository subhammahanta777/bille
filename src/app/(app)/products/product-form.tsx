"use client";

import * as React from "react";
import { useActionState } from "react";

import {
  Button,
  Card,
  Checkbox,
  Input,
  Select,
  TextLink,
  Textarea,
} from "@/components/ui";
import { saveProductAction } from "@/lib/products/actions";
import { currencySymbol } from "@/lib/products/pricing";
import {
  COMMON_UNITS,
  idleProductFormState,
  type ProductFormValues,
} from "@/lib/products/schema";

/**
 * Create / edit form for one catalogue entry.
 *
 * Built only from the design-system primitives: `Input`, `Textarea`, `Select`
 * and `Checkbox` carry the shared label / hint / error scaffolding, and `Button`
 * carries the pill, the press scale and the focus ring. Nothing here styles a
 * control directly.
 *
 * Two things are worth calling out.
 *
 * **The price field is currency-aware.** The selected currency is held in state
 * purely so the leading adornment and the hint can name it — how many decimal
 * places "12.345" may have is a fact about the currency, and a field that says
 * "£" while validating as JPY would be a trap. The authoritative validation is
 * still `productInputSchema` on the server; this is signposting, not a check.
 *
 * **Failures are ink, not colour.** Form-level errors reuse `Field`'s
 * escalation — a heavier border and a "!"-prefixed caption — because the system
 * has exactly one accent and it means "click me", not "wrong".
 */
export interface ProductFormProps {
  /** Present when editing; absent when creating. */
  productId?: string;
  initialValues: ProductFormValues;
  /** Currencies to offer, already merged with the account default and this row's. */
  currencyOptions: readonly string[];
  /** Configured tax rates from settings, offered as datalist suggestions. */
  taxRateOptions?: readonly { label: string; percent: string }[];
  submitLabel: string;
}

export function ProductForm({
  productId,
  initialValues,
  currencyOptions,
  taxRateOptions = [],
  submitLabel,
}: ProductFormProps) {
  const [state, formAction, pending] = useActionState(
    saveProductAction,
    idleProductFormState(initialValues),
  );

  // The action echoes the submitted values back, so a rejected submit keeps
  // what was typed; before the first submit there is nothing to echo.
  const values = state.values;
  const [currency, setCurrency] = React.useState(values.currency);

  const symbol = currencySymbol(currency);
  const unitListId = React.useId();
  const rateListId = React.useId();

  return (
    <form action={formAction} className="flex flex-col gap-md" noValidate>
      {productId ? <input type="hidden" name="id" value={productId} /> : null}

      {state.message ? (
        <p
          role="alert"
          className="rounded-sm border border-ink bg-canvas-parchment px-sm py-xs text-caption-strong text-ink"
        >
          <span aria-hidden="true">! </span>
          {state.message}
        </p>
      ) : null}

      <Card padding="md">
        <div className="grid grid-cols-1 gap-md md:grid-cols-2">
          <Input
            name="name"
            label="Name"
            required
            autoFocus
            maxLength={200}
            defaultValue={values.name}
            error={state.fieldErrors?.name}
            containerClassName="md:col-span-2"
            hint="What this line will be called on an invoice."
          />

          <Textarea
            name="description"
            label="Description"
            rows={3}
            maxLength={2000}
            defaultValue={values.description}
            error={state.fieldErrors?.description}
            containerClassName="md:col-span-2"
            hint="Appended to the name on the invoice line, after an em dash."
          />

          <Input
            name="sku"
            label="Item code"
            maxLength={64}
            defaultValue={values.sku}
            error={state.fieldErrors?.sku}
            hint="Optional. Must be unique across the catalogue."
          />

          <Input
            name="defaultUnit"
            label="Unit of measure"
            required
            maxLength={32}
            list={unitListId}
            defaultValue={values.defaultUnit}
            error={state.fieldErrors?.defaultUnit}
            hint="Free text — “hour”, “item”, “per API call”."
          />
          <datalist id={unitListId}>
            {COMMON_UNITS.map((unit) => (
              <option key={unit} value={unit} />
            ))}
          </datalist>

          <Select
            name="currency"
            label="Currency"
            required
            value={currency}
            onChange={(event) => setCurrency(event.currentTarget.value)}
            error={state.fieldErrors?.currency}
            options={currencyOptions.map((code) => ({ value: code, label: code }))}
          />

          <Input
            name="defaultUnitPrice"
            label="Default unit price"
            inputMode="decimal"
            autoComplete="off"
            leading={symbol || undefined}
            defaultValue={values.defaultUnitPrice}
            error={state.fieldErrors?.defaultUnitPrice}
            hint={`Per unit, in ${currency}. Leave blank for price on application.`}
          />

          <Input
            name="defaultTaxRatePercent"
            label="Default tax rate"
            inputMode="decimal"
            autoComplete="off"
            list={taxRateOptions.length > 0 ? rateListId : undefined}
            defaultValue={values.defaultTaxRatePercent}
            error={state.fieldErrors?.defaultTaxRatePercent}
            hint="A percentage — enter 20 for 20% VAT, 0 for zero-rated."
          />
          {taxRateOptions.length > 0 ? (
            <datalist id={rateListId}>
              {taxRateOptions.map((option) => (
                <option key={option.percent} value={option.percent} label={option.label} />
              ))}
            </datalist>
          ) : null}

          <Checkbox
            name="isActive"
            label="Active"
            defaultChecked={values.isActive}
            containerClassName="md:col-span-2"
            hint="Inactive items stay on documents that already use them, but stop being offered when adding a line."
          />
        </div>
      </Card>

      <div className="flex items-center gap-md">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : submitLabel}
        </Button>
        <TextLink href="/products">Cancel</TextLink>
      </div>
    </form>
  );
}
