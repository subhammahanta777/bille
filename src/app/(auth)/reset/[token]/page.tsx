import type { Metadata } from "next";

import { Card, TextLink } from "@/components/ui";

import { ConfirmResetForm } from "./confirm-form";

export const metadata: Metadata = {
  title: "Choose a new password",
  description: "Confirm your password reset.",
};

/**
 * `/reset/[token]`.
 *
 * Unlike the invitation page, there is nothing safe to preview server-side —
 * revealing "this token is valid" or "this is the account it belongs to"
 * before a password is even typed would itself leak account existence. The
 * form always renders; `confirmPasswordResetAction` is where an invalid or
 * expired token is discovered, on submit.
 */
export default async function ConfirmResetPage({ params }: PageProps<"/reset/[token]">) {
  const { token } = await params;

  return (
    <>
      <div className="mb-xl text-center">
        <h1 className="font-display text-display-md text-ink">Finvoyce</h1>
      </div>

      <Card padding="lg">
        <h2 className="mb-md font-display text-body-strong text-ink">Choose a new password</h2>
        <ConfirmResetForm token={token} />
      </Card>

      <p className="mt-lg text-center text-caption text-ink-muted-48">
        <TextLink href="/reset">Request a new link</TextLink> if this one has expired.
      </p>
    </>
  );
}
