"use client";

import { Input, Textarea } from "@/components/ui";
import { saveTaxSettingsAction } from "@/lib/settings/actions";
import { emptySettingsState } from "@/lib/settings/schema";

import { StepForm } from "../step-form";

export function TaxForm() {
  return (
    <StepForm
      action={saveTaxSettingsAction}
      initialState={emptySettingsState}
      nextHref="/setup/numbering"
    >
      {(state) => (
        <>
          <Input
            name="defaultTaxRatePercent"
            label="Default tax rate (%)"
            defaultValue="20"
            hint="Applied to a new line item unless you pick another rate."
            error={state.fieldErrors?.defaultTaxRatePercent}
          />
          <div className="grid grid-cols-2 gap-md">
            <Input
              name="fiscalYearStartMonth"
              type="number"
              min={1}
              max={12}
              label="Fiscal year start — month"
              defaultValue={1}
              error={state.fieldErrors?.fiscalYearStartMonth}
            />
            <Input
              name="fiscalYearStartDay"
              type="number"
              min={1}
              max={31}
              label="Fiscal year start — day"
              defaultValue={1}
              error={state.fieldErrors?.fiscalYearStartDay}
            />
          </div>
          <Textarea
            name="taxRates"
            label="Additional tax rates"
            hint={'Optional. One "Label:Percent" pair per line, e.g. "Reduced:5"'}
            rows={3}
            error={state.fieldErrors?.taxRates}
          />
        </>
      )}
    </StepForm>
  );
}
