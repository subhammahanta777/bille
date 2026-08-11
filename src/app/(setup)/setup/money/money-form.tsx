"use client";

import { useState } from "react";

import { Input, Select } from "@/components/ui";
import { saveDocumentDefaultsAction } from "@/lib/settings/actions";
import { emptySettingsState } from "@/lib/settings/schema";
import type { CountryDefaults } from "@/lib/settings/country-defaults";
import { detectTimezone } from "@/lib/settings/timezone";

import { StepForm } from "../step-form";

const CURRENCIES = ["USD", "EUR", "GBP", "CAD", "AUD", "NZD", "CHF", "JPY", "INR", "ZAR"];

export function MoneyForm({
  suggested,
  country,
}: {
  /** Currency and locale implied by the business country, or null when unrecognised. */
  suggested: CountryDefaults | null;
  /** Shown only so the suggestion can say where it came from. */
  country: string | null;
}) {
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
            defaultValue={suggested?.currency ?? "USD"}
            options={CURRENCIES.map((code) => ({ value: code, label: code }))}
            error={state.fieldErrors?.defaultCurrency}
          />
          <Input
            name="defaultLocale"
            label="Locale"
            defaultValue={suggested?.locale ?? "en-US"}
            hint={
              suggested && country
                ? `Suggested for ${country}. Used to format dates and numbers — change it if that is not right.`
                : "Used to format dates and numbers, e.g. en-US or en-GB."
            }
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
