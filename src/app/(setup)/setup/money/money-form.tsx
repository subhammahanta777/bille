"use client";

import { useState } from "react";

import { Input, Select } from "@/components/ui";
import { saveDocumentDefaultsAction } from "@/lib/settings/actions";
import { emptySettingsState } from "@/lib/settings/schema";
import { detectTimezone } from "@/lib/settings/timezone";

import { StepForm } from "../step-form";

const CURRENCIES = ["USD", "EUR", "GBP", "CAD", "AUD", "NZD", "CHF", "JPY", "INR", "ZAR"];

export function MoneyForm() {
  // Detected once on mount; the visitor's own browser is the best guess for
  // "what timezone is this business in" that a first-run wizard can make
  // without asking.
  // `detectTimezone` rather than reading Intl directly: many machines report a
  // deprecated identifier ("Asia/Calcutta"), and this is where it would be
  // stored on the business record and shown back to the user.
  const [timezone] = useState(detectTimezone);

  return (
    <StepForm
      action={saveDocumentDefaultsAction}
      initialState={emptySettingsState}
      nextHref="/setup/tax"
    >
      {(state) => (
        <>
          <Select
            name="defaultCurrency"
            label="Currency"
            defaultValue="USD"
            options={CURRENCIES.map((code) => ({ value: code, label: code }))}
            error={state.fieldErrors?.defaultCurrency}
          />
          <Input
            name="defaultLocale"
            label="Locale"
            defaultValue="en-US"
            hint="Used to format dates and numbers, e.g. en-US or en-GB."
            error={state.fieldErrors?.defaultLocale}
          />
          <input type="hidden" name="timezone" value={timezone} />
          <p className="text-caption text-ink-muted-80">Timezone detected as {timezone}.</p>
          <Input
            name="defaultPaymentTermsDays"
            type="number"
            min={0}
            max={365}
            label="Default payment terms (days)"
            defaultValue={14}
            error={state.fieldErrors?.defaultPaymentTermsDays}
          />
        </>
      )}
    </StepForm>
  );
}
