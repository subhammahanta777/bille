"use client";

import { useTransition } from "react";

import { logoutAction } from "@/lib/auth/actions";
import { forgetGuestDraft } from "@/lib/landing/draft";
import { TextButton } from "@/components/ui/text-link";

/**
 * Who is signed in, and the way out.
 *
 * The shell had no sign-out control at all: `logoutAction` existed with no
 * caller, so the only way to end a session was to delete the cookie by hand or
 * wait thirty days. It sits in {component.global-nav} — the account strip — in
 * {typography.nav-link} on the black surface, which is where account-level
 * chrome belongs.
 *
 * A button rather than a link, because signing out is a mutation: a `GET` that
 * destroys a session can be triggered by a prefetch or a link-scanner.
 */
export function AccountMenu({ name, role }: { name: string; role: string }) {
  const [pending, startTransition] = useTransition();

  return (
    <span className="flex items-center gap-md">
      <span className="hidden text-nav-link text-body-muted sm:inline">
        {name} · {role}
      </span>
      <TextButton
        tone="dark"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            // Before the session ends, not after: `sessionStorage` survives a
            // sign-out, so a draft left in this tab would still look like it
            // belonged to whoever signs in next. Clearing the draft and the
            // session token together closes the shared-machine case that the
            // per-session check alone cannot — the tab is the same tab.
            forgetGuestDraft();
            await logoutAction();
          })
        }
        // Overrides TextButton's default text-body (17px) with the strip's own
        // text-nav-link (12px) — both are font-size-only utilities, and
        // text-nav-link is declared after text-body in globals.css so it wins.
        // See ui/README.md's "Caveat on className overrides".
        className="text-nav-link"
      >
        {pending ? "Signing out…" : "Sign out"}
      </TextButton>
    </span>
  );
}
