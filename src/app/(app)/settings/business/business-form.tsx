"use client";

import * as React from "react";
import { useActionState } from "react";

import { Card, CardHeader, Input } from "@/components/ui";
import { SaveRow, SettingsBanner } from "@/lib/settings/form-feedback";
import { businessHeaderBlock } from "@/lib/settings/print";
import { saveBusinessDetailsAction } from "@/lib/settings/actions";
import { emptySettingsState } from "@/lib/settings/schema";

/**
 * Business details (§5 — "the business name, contact information, logo, and the
 * information that appears on documents").
 *
 * The form is controlled rather than uncontrolled so the panel beside it can
 * show the header block *as it will print*, live, using the same pure helpers
 * the renderer uses. §5's phrase is "the information that appears on
 * documents", and the honest way to configure that is to show the appearance,
 * not to describe it — otherwise the only way to find out that the second
 * address line leaves a gap is to send an invoice.
 *
 * The logo lives on /settings/branding; this screen is the text half.
 */

export type BusinessFieldValues = Record<BusinessFieldName, string>;

const FIELD_NAMES = [
  "businessName",
  "legalName",
  "contactEmail",
  "contactPhone",
  "website",
  "addressLine1",
  "addressLine2",
  "city",
  "region",
  "postalCode",
  "country",
  "taxNumber",
  "companyRegistrationNumber",
  "additionalTaxIdentifier",
] as const;

export type BusinessFieldName = (typeof FIELD_NAMES)[number];

export interface BusinessFormProps {
  values: BusinessFieldValues;
  canEdit: boolean;
}

export function BusinessForm({ values, canEdit }: BusinessFormProps) {
  const [state, action, pending] = useActionState(saveBusinessDetailsAction, emptySettingsState);
  const [draft, setDraft] = React.useState<BusinessFieldValues>(values);
  const errors = state.fieldErrors ?? {};

  const set = (name: BusinessFieldName) => (event: React.ChangeEvent<HTMLInputElement>) => {
    const next = event.target.value;
    setDraft((current) => ({ ...current, [name]: next }));
  };

  const field = (name: BusinessFieldName, label: string, extra?: Partial<{ type: string; hint: string; containerClassName: string; autoComplete: string; maxLength: number; required: boolean }>) => (
    <Input
      name={name}
      label={label}
      value={draft[name]}
      onChange={set(name)}
      error={errors[name]}
      {...extra}
    />
  );

  return (
    <div className="grid grid-cols-1 gap-lg lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <Card>
        <CardHeader
          title="Business details"
          description="Who you are, how clients reach you, and the identifiers your invoices must carry."
        />

        <form action={action} className="mt-md flex flex-col gap-md">
          <SettingsBanner state={state} />

          <fieldset disabled={!canEdit || pending} className="flex flex-col gap-md">
            <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
              {field("businessName", "Trading name", { required: true, autoComplete: "organization" })}
              {field("legalName", "Registered name", {
                hint: "Only shown when it differs from the trading name.",
              })}
            </div>

            <div className="flex flex-col gap-sm">
              <span className="text-caption-strong text-ink">Contact</span>
              <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
                {field("contactEmail", "Email", { type: "email", autoComplete: "email" })}
                {field("contactPhone", "Phone", { type: "tel", autoComplete: "tel" })}
                {field("website", "Website", { containerClassName: "sm:col-span-2" })}
              </div>
            </div>

            <div className="flex flex-col gap-sm">
              <span className="text-caption-strong text-ink">Address</span>
              <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
                {field("addressLine1", "Address line 1", { containerClassName: "sm:col-span-2" })}
                {field("addressLine2", "Address line 2", { containerClassName: "sm:col-span-2" })}
                {field("city", "City")}
                {field("region", "Region or county")}
                {field("postalCode", "Postcode")}
                {field("country", "Country")}
              </div>
            </div>

            <div className="flex flex-col gap-sm">
              <span className="text-caption-strong text-ink">Tax identifiers</span>
              <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
                {field("taxNumber", "VAT number")}
                {field("companyRegistrationNumber", "Company number")}
                {field("additionalTaxIdentifier", "Other identifier", {
                  hint: "Anything else your jurisdiction requires on the face of an invoice.",
                  containerClassName: "sm:col-span-2",
                })}
              </div>
            </div>
          </fieldset>

          <SaveRow
            canEdit={canEdit}
            pending={pending}
            label="Save business details"
            deniedMessage="Only the owner can change the business details."
          />
        </form>
      </Card>

      <DocumentHeaderPreview values={draft} />
    </div>
  );
}

/** The header block exactly as a document prints it, blanks omitted. */
function DocumentHeaderPreview({ values }: { values: BusinessFieldValues }) {
  const block = businessHeaderBlock(values);

  return (
    <Card tone="parchment" className="h-fit lg:sticky lg:top-[68px]">
      <CardHeader
        title="On your documents"
        description="The header block, with empty fields left out."
      />

      {block.isEmpty ? (
        <p className="mt-md text-body text-ink-muted-80">
          Nothing is configured yet, so documents print without a business header.
        </p>
      ) : (
        <div className="mt-md flex flex-col gap-sm">
          {block.name ? <p className="text-body-strong text-ink">{block.name}</p> : null}
          {block.legalName ? (
            <p className="text-caption text-ink-muted-80">{block.legalName}</p>
          ) : null}

          {block.address.length > 0 ? (
            <address className="not-italic text-body text-ink-muted-80">
              {block.address.map((line) => (
                <span key={line} className="block">
                  {line}
                </span>
              ))}
            </address>
          ) : null}

          {block.contact.length > 0 ? (
            <p className="text-body text-ink-muted-80">
              {block.contact.map((line) => (
                <span key={line} className="block">
                  {line}
                </span>
              ))}
            </p>
          ) : null}

          {block.identifiers.length > 0 ? (
            <dl className="mt-xs flex flex-col gap-xxs border-t border-hairline pt-sm">
              {block.identifiers.map((row) => (
                <div key={row.label} className="flex justify-between gap-sm">
                  <dt className="text-caption text-ink-muted-48">{row.label}</dt>
                  <dd className="text-caption-strong text-ink">{row.value}</dd>
                </div>
              ))}
            </dl>
          ) : null}
        </div>
      )}
    </Card>
  );
}
