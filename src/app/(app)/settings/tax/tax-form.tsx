"use client";

import * as React from "react";
import { useActionState } from "react";

import { Card, CardHeader, Input, Select, Textarea } from "@/components/ui";
import { saveTaxSettingsAction } from "@/lib/settings/actions";
import { fiscalYearFor, formatFiscalYearRange, isValidFiscalYearStart, MONTH_LABELS } from "@/lib/settings/fiscal";
import { SaveRow, SettingsBanner } from "@/lib/settings/form-feedback";
import { emptySettingsState, parseTaxRateLines } from "@/lib/settings/schema";

/**
 * Tax settings (§5 — "configuration of local tax and VAT rates and the fiscal
 * year start date").
 *
 * §3's own example of what a team member must not touch is "tax or payment
 * settings", so this screen (like payments) is gated on its own permission,
 * `manage_tax_settings`, which the matrix makes ungrantable to a team member at
 * all — enforced again in the action, this fieldset is presentation only.
 */

export interface TaxFieldValues {
  defaultTaxRatePercent: string;
  taxNote: string;
  fiscalYearStartMonth: number;
  fiscalYearStartDay: number;
  taxRates: string;
}

export interface TaxFormProps {
  values: TaxFieldValues;
  canEdit: boolean;
}

const MONTH_OPTIONS = MONTH_LABELS.map((label, index) => ({
  value: String(index + 1),
  label,
}));

export function TaxForm({ values, canEdit }: TaxFormProps) {
  const [state, action, pending] = useActionState(saveTaxSettingsAction, emptySettingsState);
  const [draft, setDraft] = React.useState(values);
  const errors = state.fieldErrors ?? {};

  const rates = parseTaxRateLines(draft.taxRates);
  const validFiscalStart = isValidFiscalYearStart(draft.fiscalYearStartMonth, draft.fiscalYearStartDay);
  const range = validFiscalStart
    ? formatFiscalYearRange(fiscalYearFor(draft.fiscalYearStartMonth, draft.fiscalYearStartDay))
    : null;

  return (
    <div className="grid grid-cols-1 gap-lg lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <Card>
        <CardHeader
          title="Tax"
          description="The rate offered on a new line, the rates the editor can pick from, and the year reporting runs against."
        />

        <form action={action} className="mt-md flex flex-col gap-md">
          <SettingsBanner state={state} />

          <fieldset disabled={!canEdit || pending} className="flex flex-col gap-md">
            <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
              <Input
                name="defaultTaxRatePercent"
                label="Default tax rate (%)"
                inputMode="decimal"
                value={draft.defaultTaxRatePercent}
                onChange={(event) =>
                  setDraft((current) => ({ ...current, defaultTaxRatePercent: event.target.value }))
                }
                error={errors.defaultTaxRatePercent}
                hint="Applied to a new line item until the user picks a different rate."
              />
              <Input
                name="taxNote"
                label="Tax note"
                value={draft.taxNote}
                onChange={(event) => setDraft((current) => ({ ...current, taxNote: event.target.value }))}
                hint="For example “Not VAT registered”. Prints beside the tax total."
              />
            </div>

            <div className="flex flex-col gap-sm">
              <span className="text-caption-strong text-ink">Fiscal year start</span>
              <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
                <Select
                  name="fiscalYearStartMonth"
                  label="Month"
                  value={String(draft.fiscalYearStartMonth)}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      fiscalYearStartMonth: Number(event.target.value),
                    }))
                  }
                  options={MONTH_OPTIONS}
                />
                <Input
                  name="fiscalYearStartDay"
                  label="Day"
                  type="number"
                  min={1}
                  max={31}
                  value={draft.fiscalYearStartDay}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      fiscalYearStartDay: Number(event.target.value),
                    }))
                  }
                  error={errors.fiscalYearStartDay}
                />
              </div>
              <p className="text-caption text-ink-muted-48">
                {range ? `Your current year runs ${range}.` : "Choose a day that exists in that month."}
              </p>
            </div>

            <Textarea
              name="taxRates"
              label="Rates offered in the editor"
              rows={4}
              value={draft.taxRates}
              onChange={(event) => setDraft((current) => ({ ...current, taxRates: event.target.value }))}
              hint="One per line, as label:percent — for example Standard:20"
            />
          </fieldset>

          <SaveRow
            canEdit={canEdit}
            pending={pending}
            label="Save tax settings"
            deniedMessage="Only the owner can change tax settings."
          />
        </form>
      </Card>

      <Card tone="parchment" className="h-fit lg:sticky lg:top-[68px]">
        <CardHeader title="Rates available in the editor" description="What a team member sees on a new line." />

        {rates.length === 0 ? (
          <p className="mt-md text-body text-ink-muted-80">
            No rates configured yet — the default rate above is the only one offered.
          </p>
        ) : (
          <dl className="mt-md flex flex-col gap-xxs">
            {rates.map((rate) => (
              <div key={rate.label} className="flex justify-between gap-sm border-b border-hairline py-xs last:border-b-0">
                <dt className="text-body text-ink">{rate.label}</dt>
                <dd className="text-body-strong text-ink tabular-nums">{rate.percent}%</dd>
              </div>
            ))}
          </dl>
        )}

        <p className="mt-md text-caption text-ink-muted-48">
          Only the owner or a user with tax settings granted can change this page — a team member
          can still see the rate applied to the document they are drafting.
        </p>
      </Card>
    </div>
  );
}
