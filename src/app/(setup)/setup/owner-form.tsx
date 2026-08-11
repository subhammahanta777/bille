"use client";

import { Input, PasswordInput } from "@/components/ui";
import { createOwnerAction } from "@/lib/accounts/setup-actions";
import { emptyAccountFormState } from "@/lib/accounts/schema";

import { StepForm } from "./step-form";

export function OwnerForm() {
  return (
    <StepForm
      action={createOwnerAction}
      initialState={emptyAccountFormState}
      nextHref="/setup/business"
      submitLabel="Create account"
    >
      {(state) => (
        <>
          <Input
            name="name"
            label="Your name"
            autoComplete="name"
            required
            autoFocus
            error={state.fieldErrors?.name}
            defaultValue={state.values?.name ?? ""}
          />
          <Input
            name="email"
            type="email"
            label="Email"
            autoComplete="username"
            inputMode="email"
            required
            error={state.fieldErrors?.email}
            defaultValue={state.values?.email ?? ""}
          />
          <PasswordInput
            name="password"
            label="Password"
            autoComplete="new-password"
            hint="At least 12 characters."
            required
            error={state.fieldErrors?.password}
          />
          <PasswordInput
            name="confirmPassword"
            label="Confirm password"
            autoComplete="new-password"
            required
            error={state.fieldErrors?.confirmPassword}
          />
        </>
      )}
    </StepForm>
  );
}
