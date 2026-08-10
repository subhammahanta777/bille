"use client";

import { useActionState, useEffect } from "react";

import { Button, ButtonLink } from "@/components/ui";
import { confirmVerificationAction } from "@/lib/accounts/verification";
import { emptyAccountFormState, type AccountFormState } from "@/lib/accounts/schema";

export function ConfirmVerificationForm({ token }: { token: string }) {
  const [state, formAction, pending] = useActionState<AccountFormState, FormData>(
    confirmVerificationAction,
    emptyAccountFormState,
  );

  useEffect(() => {
    if (state.status === "success") window.location.replace("/dashboard");
  }, [state.status]);

  if (state.status === "success") {
    return (
      <div className="flex flex-col gap-md">
        <p role="status" className="text-body text-ink">
          {state.message}
        </p>
        <ButtonLink href="/dashboard" fullWidth prefetch={false}>
          Continue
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

      <Button type="submit" fullWidth disabled={pending}>
        {pending ? "Confirming…" : "Confirm email address"}
      </Button>
    </form>
  );
}
