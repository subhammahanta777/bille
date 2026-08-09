"use client";

import { useActionState } from "react";

import { Button, Input } from "@/components/ui";
import { requestPasswordResetAction } from "@/lib/accounts/password";
import { emptyAccountFormState, type AccountFormState } from "@/lib/accounts/schema";

export function RequestResetForm() {
  const [state, formAction, pending] = useActionState<AccountFormState, FormData>(
    requestPasswordResetAction,
    emptyAccountFormState,
  );

  if (state.status === "success") {
    return (
      <p role="status" className="text-body text-ink">
        {state.message}
      </p>
    );
  }

  return (
    <form action={formAction} className="flex flex-col gap-md" noValidate>
      {state.status === "error" && state.message ? (
        <p
          role="alert"
          className="rounded-sm border border-ink bg-canvas-parchment px-sm py-xs text-caption-strong text-ink"
        >
          <span aria-hidden="true">! </span>
          {state.message}
        </p>
      ) : null}

      <Input
        name="email"
        type="email"
        label="Email"
        autoComplete="username"
        inputMode="email"
        autoFocus
        required
        error={state.fieldErrors?.email}
      />

      <Button type="submit" fullWidth disabled={pending} className="mt-xs">
        {pending ? "Sending…" : "Send reset link"}
      </Button>
    </form>
  );
}
