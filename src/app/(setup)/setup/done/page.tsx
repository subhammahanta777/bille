import type { Metadata } from "next";

import { ButtonLink, Card } from "@/components/ui";
import { requireWizardAccess } from "@/lib/accounts/setup";

export const metadata: Metadata = { title: "All set — Bille setup" };

export default async function SetupDonePage() {
  const owner = await requireWizardAccess();

  return (
    <Card padding="lg" className="text-center">
      <h2 className="font-display text-body-strong text-ink">You&apos;re all set, {owner.name.split(" ")[0]}.</h2>
      <p className="mx-auto mt-xs max-w-[46ch] text-body text-ink-muted-80">
        Business details, currency and tax are configured. Everything here can be changed later in Settings —
        including inviting your team.
      </p>
      <ButtonLink href="/dashboard" className="mt-lg">
        Go to your dashboard
      </ButtonLink>
    </Card>
  );
}
