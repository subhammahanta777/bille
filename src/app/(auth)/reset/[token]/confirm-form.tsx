"use client";

import { useActionState } from "react";

import { Button, ButtonLink, Input } from "@/components/ui";
import { confirmPasswordResetAction } from "@/lib/accounts/password";
import { emptyAccountFormState, type AccountFormState } from "@/lib/accounts/schema";

export function ConfirmResetForm({ token }: { token: string }) {
  const [state, formAction, pending] = useActionState<AccountFormState, FormData>(
    confirmPasswordResetAction,
    emptyAccountFormState,
  );

  if (state.status === "success") {
    return (
      <div className="flex flex-col gap-md">
        <p role="status" className="text-body text-ink">
          {state.message}
        </p>
        <ButtonLink href="/dashboard" fullWidth>
          Go to your dashboard
        </ButtonLink>
      </div>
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

      <input type="hidden" name="token" value={token} />

      <Input
        name="password"
        type="password"
        label="New password"
        autoComplete="new-password"
        hint="At least 12 characters."
        required
        autoFocus
        error={state.fieldErrors?.password}
      />
      <Input
        name="confirmPassword"
        type="password"
        label="Confirm new password"
        autoComplete="new-password"
        required
        error={state.fieldErrors?.confirmPassword}
      />

      <Button type="submit" fullWidth disabled={pending} className="mt-xs">
        {pending ? "Saving…" : "Set new password"}
      </Button>
    </form>
  );
}
