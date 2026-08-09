"use client";

import { useActionState } from "react";

import {
  Button,
  ButtonLink,
  Card,
  Input,
  SectionDivider,
  Select,
  Textarea,
} from "@/components/ui";
import {
  CURRENCY_OPTIONS,
  emptyClientFormState,
  emptyClientFormValues,
  type ClientFormState,
  type ClientFormValues,
} from "@/lib/clients/schema";

/**
 * The create and edit form (§4.6 — company name, contact person, email, phone,
 * billing address, tax identifiers, default currency and notes).
 *
 * Built only from the primitives: `Input`, `Select` and `Textarea` carry the
 * label / hint / error scaffolding and the ink-escalation error treatment, so
 * nothing here styles a control. Spacing is the working-application dialect —
 * a two-column grid with {spacing.md} gaps, not marketing air.
 */
export interface ClientFormProps {
  /** A Server Action, already bound to the client id when editing. */
  action: (state: ClientFormState, formData: FormData) => Promise<ClientFormState>;
  defaultValues?: ClientFormValues;
  submitLabel: string;
  pendingLabel: string;
  cancelHref: string;
}

export function ClientForm({
  action,
  defaultValues,
  submitLabel,
  pendingLabel,
  cancelHref,
}: ClientFormProps) {
  const [state, formAction, pending] = useActionState<ClientFormState, FormData>(
    action,
    emptyClientFormState,
  );

  const values = state.values ?? defaultValues ?? emptyClientFormValues();
  const errors = state.fieldErrors ?? {};

  // A currency imported from a CSV may sit outside the offered list; it must
  // still survive a round-trip through the edit form.
  const currencyOptions = CURRENCY_OPTIONS.some((option) => option.value === values.currency)
    ? CURRENCY_OPTIONS
    : [{ value: values.currency, label: values.currency }, ...CURRENCY_OPTIONS];

  return (
    <form action={formAction} className="flex flex-col gap-lg" noValidate>
      {state.message ? (
        <p
          role="alert"
          className="rounded-sm border border-ink bg-canvas-parchment px-sm py-xs text-caption-strong text-ink"
        >
          <span aria-hidden="true">! </span>
          {state.message}
        </p>
      ) : null}

      <Card padding="lg">
        <div className="grid grid-cols-1 gap-md md:grid-cols-2">
          <Input
            name="companyName"
            label="Company name"
            required
            autoFocus
            maxLength={200}
            autoComplete="organization"
            defaultValue={values.companyName}
            error={errors.companyName}
            containerClassName="md:col-span-2"
          />
          <Input
            name="contactPerson"
            label="Contact person"
            maxLength={160}
            autoComplete="name"
            defaultValue={values.contactPerson}
            error={errors.contactPerson}
          />
          <Input
            name="email"
            type="email"
            label="Email"
            inputMode="email"
            maxLength={254}
            autoComplete="email"
            defaultValue={values.email}
            error={errors.email}
            hint="Used when documents are emailed to this client."
          />
          <Input
            name="phone"
            type="tel"
            label="Phone"
            maxLength={60}
            autoComplete="tel"
            defaultValue={values.phone}
            error={errors.phone}
          />
          <Input
            name="website"
            label="Website"
            maxLength={255}
            autoComplete="url"
            defaultValue={values.website}
            error={errors.website}
          />
        </div>

        <SectionDivider label="Billing address" spacing="md" />

        <div className="grid grid-cols-1 gap-md md:grid-cols-2">
          <Input
            name="billingAddressLine1"
            label="Address line 1"
            maxLength={200}
            autoComplete="address-line1"
            defaultValue={values.billingAddressLine1}
            error={errors.billingAddressLine1}
            containerClassName="md:col-span-2"
          />
          <Input
            name="billingAddressLine2"
            label="Address line 2"
            maxLength={200}
            autoComplete="address-line2"
            defaultValue={values.billingAddressLine2}
            error={errors.billingAddressLine2}
            containerClassName="md:col-span-2"
          />
          <Input
            name="billingCity"
            label="City"
            maxLength={120}
            autoComplete="address-level2"
            defaultValue={values.billingCity}
            error={errors.billingCity}
          />
          <Input
            name="billingRegion"
            label="Region or county"
            maxLength={120}
            autoComplete="address-level1"
            defaultValue={values.billingRegion}
            error={errors.billingRegion}
          />
          <Input
            name="billingPostalCode"
            label="Postcode"
            maxLength={32}
            autoComplete="postal-code"
            defaultValue={values.billingPostalCode}
            error={errors.billingPostalCode}
          />
          <Input
            name="billingCountry"
            label="Country"
            maxLength={2}
            autoComplete="country"
            defaultValue={values.billingCountry}
            error={errors.billingCountry}
            hint="Two-letter ISO code, for example GB."
            className="uppercase"
          />
        </div>

        <SectionDivider label="Tax and registration" spacing="md" />

        <div className="grid grid-cols-1 gap-md md:grid-cols-2">
          <Input
            name="taxNumber"
            label="VAT / tax number"
            maxLength={64}
            defaultValue={values.taxNumber}
            error={errors.taxNumber}
          />
          <Input
            name="registrationNumber"
            label="Company registration number"
            maxLength={64}
            defaultValue={values.registrationNumber}
            error={errors.registrationNumber}
          />
        </div>

        <SectionDivider label="Document defaults" spacing="md" />

        <div className="grid grid-cols-1 gap-md md:grid-cols-2">
          <Select
            name="currency"
            label="Default currency"
            options={currencyOptions}
            defaultValue={values.currency}
            error={errors.currency}
            hint="Applied to new documents raised for this client."
          />
          <Input
            name="defaultPaymentTermsDays"
            label="Payment terms (days)"
            type="number"
            inputMode="numeric"
            min={0}
            max={365}
            step={1}
            defaultValue={values.defaultPaymentTermsDays}
            error={errors.defaultPaymentTermsDays}
            hint="Leave blank to use the account default."
          />
          <Textarea
            name="notes"
            label="Notes"
            rows={4}
            maxLength={4000}
            defaultValue={values.notes}
            error={errors.notes}
            containerClassName="md:col-span-2"
            hint="Internal only — never printed on a document."
          />
        </div>
      </Card>

      <div className="flex items-center gap-sm">
        <Button type="submit" disabled={pending}>
          {pending ? pendingLabel : submitLabel}
        </Button>
        <ButtonLink href={cancelHref} variant="secondary">
          Cancel
        </ButtonLink>
      </div>
    </form>
  );
}
