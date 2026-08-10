"use client";

import { useActionState } from "react";

import { Button, Input } from "@/components/ui";
import { loginAction } from "@/lib/auth/actions";
import { emptyLoginState, type LoginFormState } from "@/lib/auth/login-schema";

/**
 * The sign-in form.
 *
 * Built only from the design-system primitives — `Input` carries the shared
 * label / hint / error scaffolding and `Button` the pill, the press scale and
 * the focus ring. Nothing here styles a control directly.
 *
 * Form-level failures use the same treatment `Field` uses for control-level
 * ones: an ink-weight escalation with a leading "!", never colour. The system
 * has no semantic red and adding one would break the single-accent rule.
 */
export function LoginForm({
  redirectTo,
  notice,
  defaultEmail,
}: {
  redirectTo?: string;
  /**
   * Pre-fills the address when the caller already knows it — the landing
   * page's gate passes the one typed into the invoice. `state.email` still
   * wins, so a failed attempt shows back what was actually submitted.
   */
  defaultEmail?: string;
  /**
   * A failure that happened *before* this form ran — today, a Google sign-in
   * that did not complete. It borrows the form-level treatment rather than
   * growing a second one, and `state.message` always wins over it, so a real
   * submit failure is never hidden behind a stale notice from the URL.
   */
  notice?: string;
}) {
  const [state, formAction, pending] = useActionState<LoginFormState, FormData>(
    loginAction,
    emptyLoginState,
  );

  const message = state.message ?? notice;

  return (
    <form action={formAction} className="flex flex-col gap-md" noValidate>
      {message ? (
        <p
          role="alert"
          className="rounded-sm border border-ink bg-canvas-parchment px-sm py-xs text-caption-strong text-ink"
        >
          <span aria-hidden="true">! </span>
          {message}
        </p>
      ) : null}

      <input type="hidden" name="redirectTo" value={redirectTo ?? ""} />

      <Input
        name="email"
        type="email"
        label="Email"
        autoComplete="username"
        inputMode="email"
        autoFocus
        required
        defaultValue={state.email ?? defaultEmail ?? ""}
        error={state.fieldErrors?.email}
      />

      <Input
        name="password"
        type="password"
        label="Password"
        autoComplete="current-password"
        required
        error={state.fieldErrors?.password}
      />

      <Button type="submit" fullWidth disabled={pending} className="mt-xs">
        {pending ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  );
}
