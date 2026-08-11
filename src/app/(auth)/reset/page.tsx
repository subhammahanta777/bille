import type { Metadata } from "next";

import { Card, TextLink } from "@/components/ui";

import { RequestResetForm } from "./request-form";

export const metadata: Metadata = {
  title: "Reset your password",
  description: "Request a password reset link.",
};

/** `/reset`. Reachable while signed out — see `src/proxy.ts`'s self-gated carve-out. */
export default function RequestResetPage() {
  return (
    <>
      <div className="mb-xl text-center">
        <h1 className="font-display text-display-md text-ink">Finvoyce</h1>
      </div>

      <Card padding="lg">
        <h2 className="mb-xxs font-display text-body-strong text-ink">Reset your password</h2>
        <p className="mb-md text-body text-ink-muted-80">
          Enter the email address on your account and we&apos;ll send a link to choose a new password.
        </p>
        <RequestResetForm />
      </Card>

      <p className="mt-lg text-center text-caption text-ink-muted-48">
        Remembered it after all? <TextLink href="/login">Sign in</TextLink>
      </p>
    </>
  );
}
