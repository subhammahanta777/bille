"use client";

import { Input } from "@/components/ui";
import { saveBusinessDetailsAction } from "@/lib/settings/actions";
import { emptySettingsState } from "@/lib/settings/schema";

import { StepForm } from "../step-form";

/**
 * Reuses `saveBusinessDetailsAction` verbatim — the same mutation the
 * settings screen's business-details form submits to, so nothing about
 * validation, storage or the audit entry is reimplemented here. The wizard
 * only asks for a smaller field set up front; the rest stays available (and
 * editable) in Settings afterwards.
 */
export function BusinessForm() {
  return (
    <StepForm
      action={saveBusinessDetailsAction}
      initialState={emptySettingsState}
      nextHref="/setup/money"
      skipHref="/setup/money"
    >
      {(state) => (
        <>
          <Input
            name="businessName"
            label="Business name"
            required
            autoFocus
            error={state.fieldErrors?.businessName}
          />
          <Input
            name="contactEmail"
            type="email"
            label="Contact email"
            hint="Shown to clients as your reply-to address."
            error={state.fieldErrors?.contactEmail}
          />
          <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
            <Input name="addressLine1" label="Address" error={state.fieldErrors?.addressLine1} />
            <Input name="city" label="City" error={state.fieldErrors?.city} />
            <Input name="postalCode" label="Postal code" error={state.fieldErrors?.postalCode} />
            <Input name="country" label="Country" error={state.fieldErrors?.country} />
          </div>
        </>
      )}
    </StepForm>
  );
}
