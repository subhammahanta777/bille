"use client";

import * as React from "react";
import { useActionState } from "react";

import { Button, Card, CardHeader, Checkbox, Input, Select, Textarea } from "@/components/ui";
import {
  saveBusinessDetailsAction,
  saveDocumentDefaultsAction,
  saveNumberingAction,
  savePaymentSettingsAction,
  saveTaxSettingsAction,
} from "@/lib/settings/actions";
import { emptySettingsState, type SettingsFormState } from "@/lib/settings/schema";
import { DOCUMENT_TYPES, DOCUMENT_TYPE_META } from "@/lib/documents/types";
import type { NumberingScheme } from "@/db/schema";

/**
 * The settings forms (§5).
 *
 * Each domain is its own form posting to its own Server Action, because each has
 * its own permission: business details and defaults are `manage_settings`, bank
 * details are `manage_payment_settings`, tax is `manage_tax_settings`. One giant
 * form would have to ask for the union of all three, which is exactly the
 * arrangement §3 warns against ("create documents but not change tax or payment
 * settings").
 *
 * A form the signed-in user may not submit renders disabled rather than hidden:
 * knowing the bank details exist and are managed by the owner is more useful
 * than a page with a hole in it. The action re-checks regardless.
 */

function Banner({ state }: { state: SettingsFormState }) {
  if (!state.message) return null;
  return (
    <p
      role="alert"
      className={`rounded-sm border px-sm py-xs text-caption-strong text-ink ${
        state.status === "error" ? "border-ink" : "border-hairline"
      } bg-canvas-parchment`}
    >
      {state.status === "error" ? <span aria-hidden="true">! </span> : null}
      {state.message}
    </p>
  );
}

export interface BusinessDetailsFormProps {
  values: Record<string, string>;
  canEdit: boolean;
}

export function BusinessDetailsForm({ values, canEdit }: BusinessDetailsFormProps) {
  const [state, action, pending] = useActionState(saveBusinessDetailsAction, emptySettingsState);
  const errors = state.fieldErrors ?? {};

  return (
    <Card>
      <CardHeader
        title="Business details"
        description="What appears at the top of every document you send."
      />
      <form action={action} className="mt-md flex flex-col gap-md">
        <Banner state={state} />

        <fieldset disabled={!canEdit || pending} className="grid grid-cols-1 gap-md sm:grid-cols-2">
          <Input name="businessName" label="Trading name" required defaultValue={values.businessName} error={errors.businessName} />
          <Input name="legalName" label="Registered name" defaultValue={values.legalName} error={errors.legalName} />
          <Input name="contactEmail" label="Contact email" type="email" defaultValue={values.contactEmail} error={errors.contactEmail} />
          <Input name="contactPhone" label="Contact phone" defaultValue={values.contactPhone} />
          <Input name="website" label="Website" defaultValue={values.website} containerClassName="sm:col-span-2" />
          <Input name="addressLine1" label="Address line 1" defaultValue={values.addressLine1} />
          <Input name="addressLine2" label="Address line 2" defaultValue={values.addressLine2} />
          <Input name="city" label="City" defaultValue={values.city} />
          <Input name="region" label="Region" defaultValue={values.region} />
          <Input name="postalCode" label="Postcode" defaultValue={values.postalCode} />
          <Input name="country" label="Country" defaultValue={values.country} />
          <Input name="taxNumber" label="VAT number" defaultValue={values.taxNumber} />
          <Input name="companyRegistrationNumber" label="Company number" defaultValue={values.companyRegistrationNumber} />
          <Input name="additionalTaxIdentifier" label="Other identifier" defaultValue={values.additionalTaxIdentifier} containerClassName="sm:col-span-2" />
        </fieldset>

        {canEdit ? (
          <div>
            <Button type="submit" size="compact" disabled={pending}>
              {pending ? "Saving…" : "Save business details"}
            </Button>
          </div>
        ) : (
          <p className="text-caption text-ink-muted-48">Only the owner can change these details.</p>
        )}
      </form>
    </Card>
  );
}

export interface PaymentSettingsFormProps {
  values: Record<string, string>;
  flags: Record<string, boolean>;
  canEdit: boolean;
}

export function PaymentSettingsForm({ values, flags, canEdit }: PaymentSettingsFormProps) {
  const [state, action, pending] = useActionState(savePaymentSettingsAction, emptySettingsState);

  return (
    <Card>
      <CardHeader
        title="Payment options"
        description="How clients can pay, and the bank details printed on the document."
      />
      <form action={action} className="mt-md flex flex-col gap-md">
        <Banner state={state} />

        <fieldset disabled={!canEdit || pending} className="flex flex-col gap-md">
          <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
            <Input name="bankAccountName" label="Account name" defaultValue={values.bankAccountName} />
            <Input name="bankName" label="Bank" defaultValue={values.bankName} />
            <Input name="bankAccountNumber" label="Account number" defaultValue={values.bankAccountNumber} />
            <Input name="bankSortCode" label="Sort code" defaultValue={values.bankSortCode} />
            <Input name="bankIban" label="IBAN" defaultValue={values.bankIban} />
            <Input name="bankBic" label="BIC / SWIFT" defaultValue={values.bankBic} />
          </div>

          <div className="flex flex-col gap-xs">
            <span className="text-caption-strong text-ink">Accepted methods</span>
            <Checkbox name="acceptsBankTransfer" label="Bank transfer" defaultChecked={flags.acceptsBankTransfer} />
            <Checkbox name="acceptsCard" label="Card" defaultChecked={flags.acceptsCard} />
            <Checkbox name="acceptsPaypal" label="PayPal" defaultChecked={flags.acceptsPaypal} />
            <Checkbox name="acceptsCash" label="Cash" defaultChecked={flags.acceptsCash} />
            <Checkbox name="acceptsCheque" label="Cheque" defaultChecked={flags.acceptsCheque} />
          </div>

          <Input name="paypalEmail" label="PayPal address" defaultValue={values.paypalEmail} />
          <Textarea
            name="paymentInstructions"
            label="Payment instructions"
            rows={3}
            defaultValue={values.paymentInstructions}
            hint="Printed on every document unless a document overrides it."
          />
        </fieldset>

        {canEdit ? (
          <div>
            <Button type="submit" size="compact" disabled={pending}>
              {pending ? "Saving…" : "Save payment options"}
            </Button>
          </div>
        ) : (
          <p className="text-caption text-ink-muted-48">
            Only the owner can change payment settings.
          </p>
        )}

        <p className="text-caption text-ink-muted-48">
          Finvoyce stores account details so they can be printed on a document. It never stores
          card numbers, gateway credentials or API keys — those belong in the provider&rsquo;s own
          dashboard.
        </p>
      </form>
    </Card>
  );
}

export interface TaxSettingsFormProps {
  values: {
    defaultTaxRatePercent: string;
    taxNote: string;
    fiscalYearStartMonth: number;
    fiscalYearStartDay: number;
    taxRates: string;
  };
  canEdit: boolean;
}

export function TaxSettingsForm({ values, canEdit }: TaxSettingsFormProps) {
  const [state, action, pending] = useActionState(saveTaxSettingsAction, emptySettingsState);
  const errors = state.fieldErrors ?? {};

  return (
    <Card>
      <CardHeader
        title="Tax"
        description="The default rate offered on a new line, and the fiscal year reporting runs against."
      />
      <form action={action} className="mt-md flex flex-col gap-md">
        <Banner state={state} />

        <fieldset disabled={!canEdit || pending} className="grid grid-cols-1 gap-md sm:grid-cols-2">
          <Input
            name="defaultTaxRatePercent"
            label="Default tax rate (%)"
            inputMode="decimal"
            defaultValue={values.defaultTaxRatePercent}
            error={errors.defaultTaxRatePercent}
          />
          <Input
            name="taxNote"
            label="Tax note"
            defaultValue={values.taxNote}
            hint="For example “Not VAT registered”."
          />
          <Input
            name="fiscalYearStartMonth"
            label="Fiscal year starts — month"
            type="number"
            min={1}
            max={12}
            defaultValue={values.fiscalYearStartMonth}
            error={errors.fiscalYearStartMonth}
          />
          <Input
            name="fiscalYearStartDay"
            label="Fiscal year starts — day"
            type="number"
            min={1}
            max={31}
            defaultValue={values.fiscalYearStartDay}
            error={errors.fiscalYearStartDay}
          />
          <Textarea
            name="taxRates"
            label="Rates offered in the editor"
            rows={4}
            defaultValue={values.taxRates}
            hint="One per line, as label:percent — for example Standard:20"
            containerClassName="sm:col-span-2"
          />
        </fieldset>

        {canEdit ? (
          <div>
            <Button type="submit" size="compact" disabled={pending}>
              {pending ? "Saving…" : "Save tax settings"}
            </Button>
          </div>
        ) : (
          <p className="text-caption text-ink-muted-48">Only the owner can change tax settings.</p>
        )}
      </form>
    </Card>
  );
}

export interface DocumentDefaultsFormProps {
  values: {
    defaultCurrency: string;
    defaultLocale: string;
    timezone: string;
    defaultPaymentTermsDays: number;
    defaultNotes: string;
    defaultFooterText: string;
  };
  canEdit: boolean;
}

export function DocumentDefaultsForm({ values, canEdit }: DocumentDefaultsFormProps) {
  const [state, action, pending] = useActionState(saveDocumentDefaultsAction, emptySettingsState);
  const errors = state.fieldErrors ?? {};

  return (
    <Card>
      <CardHeader
        title="Document defaults"
        description="What a brand-new document starts from."
      />
      <form action={action} className="mt-md flex flex-col gap-md">
        <Banner state={state} />

        <fieldset disabled={!canEdit || pending} className="grid grid-cols-1 gap-md sm:grid-cols-2">
          <Input
            name="defaultCurrency"
            label="Currency"
            maxLength={3}
            defaultValue={values.defaultCurrency}
            error={errors.defaultCurrency}
          />
          <Input
            name="defaultPaymentTermsDays"
            label="Payment terms (days)"
            type="number"
            min={0}
            max={365}
            defaultValue={values.defaultPaymentTermsDays}
            error={errors.defaultPaymentTermsDays}
          />
          <Input name="defaultLocale" label="Locale" defaultValue={values.defaultLocale} />
          <Input name="timezone" label="Timezone" defaultValue={values.timezone} />
          <Textarea
            name="defaultNotes"
            label="Default notes"
            rows={3}
            defaultValue={values.defaultNotes}
            containerClassName="sm:col-span-2"
          />
          <Textarea
            name="defaultFooterText"
            label="Default footer"
            rows={2}
            defaultValue={values.defaultFooterText}
            containerClassName="sm:col-span-2"
          />
        </fieldset>

        {canEdit ? (
          <div>
            <Button type="submit" size="compact" disabled={pending}>
              {pending ? "Saving…" : "Save defaults"}
            </Button>
          </div>
        ) : null}
      </form>
    </Card>
  );
}

export function NumberingForm({
  schemes,
  canEdit,
}: {
  schemes: Record<string, NumberingScheme>;
  canEdit: boolean;
}) {
  const [state, action, pending] = useActionState(saveNumberingAction, emptySettingsState);
  const errors = state.fieldErrors ?? {};

  return (
    <Card>
      <CardHeader
        title="Numbering"
        description="One scheme per document type. Tokens: {prefix} {yy} {yyyy} {mm} {seq}."
      />
      <form action={action} className="mt-md flex flex-col gap-md">
        <Banner state={state} />

        <fieldset disabled={!canEdit || pending} className="flex flex-col gap-md">
          {DOCUMENT_TYPES.map((type) => {
            const scheme = schemes[type];
            return (
              <div
                key={type}
                className="grid grid-cols-1 gap-sm border-b border-hairline pb-md last:border-b-0 last:pb-0 sm:grid-cols-5"
              >
                <span className="self-center text-caption-strong text-ink">
                  {DOCUMENT_TYPE_META[type].label}
                </span>
                <Input
                  name={`${type}.prefix`}
                  aria-label={`${DOCUMENT_TYPE_META[type].label} prefix`}
                  label="Prefix"
                  defaultValue={scheme?.prefix ?? ""}
                  error={errors[`${type}.prefix`]}
                />
                <Input
                  name={`${type}.padding`}
                  label="Digits"
                  type="number"
                  min={1}
                  max={10}
                  defaultValue={scheme?.padding ?? 3}
                  error={errors[`${type}.padding`]}
                />
                <Select
                  name={`${type}.reset`}
                  label="Resets"
                  defaultValue={scheme?.reset ?? "yearly"}
                  options={[
                    { value: "never", label: "Never" },
                    { value: "yearly", label: "Yearly" },
                    { value: "monthly", label: "Monthly" },
                  ]}
                />
                <Input
                  name={`${type}.format`}
                  label="Format"
                  defaultValue={scheme?.format ?? "{prefix}-{yy}-{seq}"}
                  error={errors[`${type}.format`]}
                />
              </div>
            );
          })}
        </fieldset>

        {canEdit ? (
          <div>
            <Button type="submit" size="compact" disabled={pending}>
              {pending ? "Saving…" : "Save numbering"}
            </Button>
          </div>
        ) : null}

        <p className="text-caption text-ink-muted-48">
          Changing a scheme never renumbers documents that have already been issued — their
          numbers are part of the record. The next allocation follows the new rule.
        </p>
      </form>
    </Card>
  );
}
