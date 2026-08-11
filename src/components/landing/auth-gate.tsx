"use client";

import * as React from "react";

import { LoginForm } from "@/app/(auth)/login/login-form";
import { StepForm } from "@/app/(setup)/setup/step-form";
import { Button, Input, TextButton, buttonClasses } from "@/components/ui";
import { GoogleIcon } from "@/components/google-icon";
import { emptyAccountFormState } from "@/lib/accounts/schema";
import { createOwnerAction } from "@/lib/accounts/setup-actions";

/**
 * The one wall between building an invoice and downloading it.
 *
 * Both panels reuse the forms that already exist — `LoginForm` with its
 * `redirectTo`, and `StepForm` bound to `createOwnerAction` exactly as
 * `/setup` binds it — differing only in where they land. A third copy of
 * "email, password, submit" on the landing page is a third place for a
 * throttle message or a field name to go stale.
 *
 * The panels cross-link, because the single most common thing a visitor does
 * here is guess wrong about whether they already have an account. Guessing
 * wrong should cost one click, not a failed submit and a hunt for the other
 * link.
 */

/** Where every route back into the app has to land: the page that claims the draft. */
const CLAIM_PATH = "/setup/claim";

/** Matches the design system's `sm` breakpoint, below which the dialog is a bottom sheet. */
const BOTTOM_SHEET_QUERY = "(max-width: 639px)";

export interface AuthGateProps {
  /** Rendered only when Google SSO is configured; the routes 404 otherwise. */
  googleEnabled: boolean;
  /**
   * Runs before the dialog opens. Return `false` to refuse — the builder uses
   * it to flush the draft to storage and to reveal validation errors rather
   * than send someone through signup for an invoice that will not claim.
   */
  onBeforeOpen?: () => boolean | void;
  /**
   * What the visitor has already typed into the builder's own "Your business"
   * block. Asking someone to type their name and email a second time, on the
   * screen that is already the toll for the thing they came for, is friction
   * that costs signups and buys nothing — the fields are pre-filled from it and
   * stay editable, because the address that receives the account is not
   * necessarily the address printed on the invoice.
   */
  suggestedName?: string;
  suggestedEmail?: string;
}

export function AuthGate({
  googleEnabled,
  onBeforeOpen,
  suggestedName = "",
  suggestedEmail = "",
}: AuthGateProps) {
  const dialogRef = React.useRef<HTMLDialogElement>(null);
  const [panel, setPanel] = React.useState<"signup" | "signin">("signup");

  /*
   * An iOS keyboard covers roughly the bottom half of the viewport, and a
   * bottom-sheet dialog puts the fields precisely there. The browser scrolls
   * the focused field into view inside the *page*, not inside a fixed-position
   * dialog, so the dialog has to do it for its own scroll container. Only
   * below `sm`: on a desktop this would yank a centred panel around for no
   * reason.
   */
  React.useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const onFocusIn = (event: FocusEvent) => {
      if (!window.matchMedia(BOTTOM_SHEET_QUERY).matches) return;
      const target = event.target;
      if (target instanceof HTMLElement) {
        target.scrollIntoView({ block: "center", behavior: "smooth" });
      }
    };

    dialog.addEventListener("focusin", onFocusIn);
    return () => dialog.removeEventListener("focusin", onFocusIn);
  }, []);

  const open = () => {
    if (onBeforeOpen?.() === false) return;
    dialogRef.current?.showModal();
  };

  return (
    <div className="flex flex-col gap-xs">
      <Button onClick={open}>Download this invoice</Button>
      <p className="text-caption text-ink-muted-48">
        Your invoice comes with you — it is numbered from your own sequence the moment the account
        exists.
      </p>

      {/*
        `showModal()` brings the focus trap, the initial focus (the first
        `autofocus` field in the panel), Escape-to-close and the inert
        backdrop with it. None of that is worth re-implementing.
      */}
      <dialog
        ref={dialogRef}
        aria-labelledby="auth-gate-title"
        className={[
          "w-full border-0 bg-canvas p-0 backdrop:bg-ink/40",
          // Bottom sheet below `sm`: pinned to the bottom edge, never taller
          // than the visual viewport, and scrolling inside itself.
          "max-sm:fixed max-sm:inset-x-0 max-sm:bottom-0 max-sm:top-auto max-sm:m-0 max-sm:max-h-[100dvh] max-sm:max-w-full max-sm:rounded-t-lg",
          "sm:m-auto sm:max-h-[90dvh] sm:max-w-[420px] sm:rounded-lg",
        ].join(" ")}
      >
        <div className="max-h-[100dvh] overflow-y-auto p-lg sm:max-h-[90dvh]">
          <div className="flex items-start justify-between gap-md">
            <h2 id="auth-gate-title" className="font-display text-body-strong text-ink">
              {panel === "signup" ? "Create an account" : "Sign in"}
            </h2>
            <TextButton className="text-caption" onClick={() => dialogRef.current?.close()}>
              Close
            </TextButton>
          </div>

          <p className="mt-xxs text-caption text-ink-muted-80">
            {panel === "signup"
              ? "Then your invoice is waiting on the other side, numbered and ready to download."
              : "Your invoice will be added to your account as soon as you are in."}
          </p>

          {googleEnabled ? (
            <>
              {/*
                A plain anchor, not `ButtonLink`: `next/link` prefetches, and a
                prefetch of `/api/auth/google/start` would begin an OAuth
                handshake because someone's pointer passed over the button.
              */}
              <a
                href={`/api/auth/google/start?next=${encodeURIComponent(CLAIM_PATH)}`}
                className={buttonClasses({ variant: "secondary", fullWidth: true, className: "mt-md" })}
              >
                <GoogleIcon />
                Continue with Google
              </a>
              <p className="mt-sm text-center text-caption text-ink-muted-48">or</p>
            </>
          ) : null}

          <div className="mt-md">
            {panel === "signup" ? (
              <SignUpPanel suggestedName={suggestedName} suggestedEmail={suggestedEmail} />
            ) : (
              <LoginForm redirectTo={CLAIM_PATH} defaultEmail={suggestedEmail} />
            )}
          </div>

          <p className="mt-lg text-caption text-ink-muted-48">
            {panel === "signup" ? "Already have an account? " : "No account yet? "}
            <TextButton
              className="text-caption"
              onClick={() => setPanel(panel === "signup" ? "signin" : "signup")}
            >
              {panel === "signup" ? "Sign in" : "Create one"}
            </TextButton>
          </p>
        </div>
      </dialog>
    </div>
  );
}

/**
 * `/setup`'s step 1, landing on the claim page instead of the wizard's step 2.
 * The action and the form shell are the same ones the wizard uses; only
 * `nextHref` differs, and `OwnerForm` hard-codes that.
 */
function SignUpPanel({
  suggestedName,
  suggestedEmail,
}: {
  suggestedName: string;
  suggestedEmail: string;
}) {
  return (
    <StepForm
      action={createOwnerAction}
      initialState={emptyAccountFormState}
      nextHref={CLAIM_PATH}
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
            defaultValue={state.values?.name ?? suggestedName}
          />
          <Input
            name="email"
            type="email"
            label="Email"
            autoComplete="username"
            inputMode="email"
            required
            error={state.fieldErrors?.email}
            defaultValue={state.values?.email ?? suggestedEmail}
          />
          <Input
            name="password"
            type="password"
            label="Password"
            autoComplete="new-password"
            hint="At least 12 characters."
            required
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
        </>
      )}
    </StepForm>
  );
}
