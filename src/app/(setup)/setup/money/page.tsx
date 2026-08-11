import type { Metadata } from "next";

import { Card } from "@/components/ui";
import { requireWizardAccess } from "@/lib/accounts/setup";
import { defaultsForCountry } from "@/lib/settings/country-defaults";
import { getSettings } from "@/lib/settings/queries";

import { StepShell } from "../step-shell";
import { MoneyForm } from "./money-form";

export const metadata: Metadata = { title: "Currency · Setup" };

export default async function SetupMoneyPage() {
  await requireWizardAccess();

  // The previous step asked for the country and nothing used it, so a UK
  // business was offered USD and en-US. Read it back and suggest from it —
  // `null` for an unrecognised country leaves the existing defaults alone.
  const settings = await getSettings();
  const suggested = defaultsForCountry(settings?.country);

  return (
    <Card padding="lg">
      <StepShell step={2} title="Currency and locale" description="Applies to new documents by default.">
        <MoneyForm suggested={suggested} country={settings?.country ?? null} />
      </StepShell>
    </Card>
  );
}
