import type { Metadata } from "next";

import { Card, TextLink } from "@/components/ui";

import { ConfirmVerificationForm } from "./confirm-form";

export const metadata: Metadata = {
  title: "Confirm your email address",
  description: "Email verification.",
};

/**
 * `/verify/[token]`.
 *
 * Deliberately a click, not an auto-confirm on load: an email client or
 * corporate link-scanner that pre-fetches this URL must not burn a single-use
 * token before a person ever sees the page. `confirmVerificationAction` only
 * runs when the button is pressed.
 */
export default async function VerifyEmailPage({ params }: PageProps<"/verify/[token]">) {
  const { token } = await params;

  return (
    <>
      <div className="mb-xl text-center">
        <h1 className="font-display text-display-md text-ink">Finvoyce</h1>
      </div>

      <Card padding="lg">
        <h2 className="mb-xxs font-display text-body-strong text-ink">Confirm your email address</h2>
        <p className="mb-md text-body text-ink-muted-80">
          Confirm to finish verifying this address.
        </p>
        <ConfirmVerificationForm token={token} />
      </Card>

      <p className="mt-lg text-center text-caption text-ink-muted-48">
        Already confirmed, or the link expired? <TextLink href="/login">Sign in</TextLink> and request a new one.
      </p>
    </>
  );
}
