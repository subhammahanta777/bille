import type { Metadata } from "next";

import { ButtonLink, Card } from "@/components/ui";
import { requireWizardAccess } from "@/lib/accounts/setup";
import { isEmailVerified } from "@/lib/accounts/store";

export const metadata: Metadata = { title: "All set — Finvoyce setup" };

export default async function SetupDonePage() {
  const owner = await requireWizardAccess();

  // The app itself is gated on a confirmed email — `(app)/layout.tsx` bounces an
  // unverified owner to `/verify-email`. This page used to promise "go to your
  // dashboard" and then hand the user straight into that bounce, which read as
  // broken. So it now points wherever the gate will actually let them go: the
  // confirmation step while the address is unconfirmed, the dashboard once it is.
  const verified = await isEmailVerified(owner.id, owner.email);

  return (
    <Card padding="lg" className="text-center">
      <h2 className="font-display text-body-strong text-ink">You&apos;re all set, {owner.name.split(" ")[0]}.</h2>
      {verified ? (
        <>
          <p className="mx-auto mt-xs max-w-[46ch] text-body text-ink-muted-80">
            Business details, currency and tax are configured. Everything here can be changed later in Settings —
            including inviting your team.
          </p>
          <ButtonLink href="/dashboard" className="mt-lg">
            Go to your dashboard
          </ButtonLink>
        </>
      ) : (
        <>
          <p className="mx-auto mt-xs max-w-[46ch] text-body text-ink-muted-80">
            Business details, currency and tax are configured. One last step: confirm your email address to open
            your dashboard. We&apos;ve sent a link to <strong className="text-ink">{owner.email}</strong>.
          </p>
          <ButtonLink href="/verify-email" className="mt-lg">
            Confirm your email
          </ButtonLink>
        </>
      )}
    </Card>
  );
}
