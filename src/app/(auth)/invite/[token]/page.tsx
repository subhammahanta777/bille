import type { Metadata } from "next";

import { Card, TextLink } from "@/components/ui";
import { previewInvitation } from "@/lib/invitations/queries";

import { AcceptInvitationForm } from "./accept-form";

export const metadata: Metadata = {
  title: "Accept invitation",
  description: "Join your team on Finvoyce.",
};

/**
 * `/invite/[token]`.
 *
 * Reachable while signed out — `src/proxy.ts` carries a self-gated carve-out
 * for this path. The token is the only credential: `previewInvitation` reads
 * it without consuming it, so refreshing this page or opening the link twice
 * before submitting never burns it. Submitting the form is what consumes it,
 * inside `acceptInvitationAction`.
 */
export default async function InviteAcceptPage({ params }: PageProps<"/invite/[token]">) {
  const { token } = await params;
  const invitation = await previewInvitation(token);

  if (!invitation) {
    return (
      <>
        <Wordmark />
        <Card padding="lg">
          <h2 className="mb-xs font-display text-body-strong text-ink">This invitation is no longer valid</h2>
          <p className="text-body text-ink-muted-80">
            The link may have expired, already been used, or been revoked. Ask whoever invited you to send a new
            one, or <TextLink href="/login">sign in</TextLink> if you already have an account.
          </p>
        </Card>
      </>
    );
  }

  return (
    <>
      <Wordmark />
      <Card padding="lg">
        <h2 className="mb-xxs font-display text-body-strong text-ink">Join Finvoyce</h2>
        <p className="mb-md text-body text-ink-muted-80">
          You&apos;ve been invited as <strong className="text-ink">{invitation.roleLabel}</strong>. Set a password
          for {invitation.email} to get started.
        </p>
        <AcceptInvitationForm token={token} />
      </Card>
    </>
  );
}

function Wordmark() {
  return (
    <div className="mb-xl text-center">
      <h1 className="font-display text-display-md text-ink">Finvoyce</h1>
    </div>
  );
}
