"use client";

import { useActionState, useTransition } from "react";

import { Button } from "@/components/ui";
import { resendVerificationEmailAction } from "@/lib/accounts/verification";
import { logoutAction } from "@/lib/auth/actions";
import type { AccountFormState } from "@/lib/accounts/schema";

const EMPTY: AccountFormState = { status: "idle" };

/**
 * The way out of the verification gate when the first message never arrived —
 * which, before the system-SMTP failure was made visible, was the state a new
 * owner could land in with nothing on screen to explain it.
 *
 * `resendVerificationEmailAction` enforces its own cooldown and reports the
 * remaining wait as an error message, so this component deliberately holds no
 * timer of its own.
 */
export function ResendVerificationForm() {
  const [state, formAction, pending] = useActionState<AccountFormState, FormData>(
    resendVerificationEmailAction,
    EMPTY,
  );

  return (
    <form action={formAction} className="flex flex-col gap-sm">
      {state.status !== "idle" && state.message ? (
        <p
          role="status"
          className="rounded-sm border border-ink bg-canvas-parchment px-sm py-xs text-caption-strong text-ink"
        >
          {state.status === "error" ? <span aria-hidden="true">! </span> : null}
          {state.message}
        </p>
      ) : null}

      <Button type="submit" disabled={pending} className="self-start">
        {pending ? "Sending…" : "Send the link again"}
      </Button>
    </form>
  );
}

/**
 * Sign-out from the verification gate. Signing out is a server action, not a
 * route, so this cannot be the plain link the rest of this page uses — and the
 * account menu that normally carries it lives in the `(app)` shell, which is
 * exactly what the gate is keeping the user out of.
 */
export function SignOutButton() {
  const [pending, startTransition] = useTransition();

  return (
    <Button
      type="button"
      variant="secondary"
      disabled={pending}
      onClick={() => startTransition(async () => logoutAction())}
    >
      {pending ? "Signing out…" : "Sign out"}
    </Button>
  );
}
