"use client";

import * as React from "react";

import { Input, type InputProps } from "./input";

/**
 * A password field you can read back.
 *
 * Typing a password blind is where long passphrases go wrong, and the usual
 * recovery — clear it and start again — is exactly the friction that pushes
 * people towards shorter, worse passwords. Every browser and password manager
 * offers this; the field should too.
 *
 * Deliberately *not* wired into `Input` behind `type="password"`. Two of the
 * eight password fields in this app are SMTP and API credentials being pasted
 * into settings, where a reveal button next to a saved secret is a different
 * risk conversation. Making it opt-in keeps that decision at each call site.
 *
 * The control is a `button`, so Enter and Space toggle it and it never submits
 * the form it sits in. Its accessible name changes with state rather than
 * staying "Toggle", because a screen-reader user needs to know which way it is
 * about to go, and `aria-pressed` reports which way it currently is.
 */
export function PasswordInput({ className, ...props }: InputProps) {
  const [revealed, setRevealed] = React.useState(false);

  return (
    <div className="relative">
      <Input
        {...props}
        type={revealed ? "text" : "password"}
        // Room for the button, so a long value never runs underneath it.
        className={className ? `${className} pr-[68px]` : "pr-[68px]"}
      />
      <button
        type="button"
        onClick={() => setRevealed((current) => !current)}
        aria-pressed={revealed}
        aria-label={revealed ? "Hide password" : "Show password"}
        /*
         * Positioned against the input rather than the field: `Input` renders a
         * label above and may render a hint or error below, and anchoring to
         * the whole field would drift with each of them. `top-0` with the
         * control's own height keeps it on the input row whatever else is
         * showing — except when a label is present, which `translate-y` below
         * accounts for.
         */
        className="absolute bottom-0 right-0 flex h-[46px] items-center px-sm text-caption text-ink-muted-80 transition-opacity hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
      >
        {revealed ? "Hide" : "Show"}
      </button>
    </div>
  );
}
