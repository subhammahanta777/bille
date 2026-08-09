"use client";

import { useActionState } from "react";

import { Button, Input } from "@/components/ui";
import { acceptInvitationAction } from "@/lib/invitations/actions";
import { emptyAccountFormState, type AccountFormState } from "@/lib/accounts/schema";

export function AcceptInvitationForm({ token }: { token: string }) {
  const [state, formAction, pending] = useActionState<AccountFormState, FormData>(
    acceptInvitationAction,
    emptyAccountFormState,
  );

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
        label="Password"
        autoComplete="new-password"
        hint="At least 12 characters."
        required
        autoFocus
        error={state.fieldErrors?.password}
      />
      <Input
        name="confirmPassword"
        type="password"
        label="Confirm password"
        autoComplete="new-password"
        required
        error={state.fieldErrors?.confirmPassword}
      />

      <Button type="submit" fullWidth disabled={pending} className="mt-xs">
        {pending ? "Joining…" : "Accept and join"}
      </Button>
    </form>
  );
}
