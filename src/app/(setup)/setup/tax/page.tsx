import type { Metadata } from "next";

import { Card } from "@/components/ui";
import { requireWizardAccess } from "@/lib/accounts/setup";

import { StepShell } from "../step-shell";
import { TaxForm } from "./tax-form";

export const metadata: Metadata = { title: "Tax — Finvoyce setup" };

export default async function SetupTaxPage() {
  await requireWizardAccess();

  return (
    <Card padding="lg">
      <StepShell step={3} title="Tax and fiscal year" description="You can add more rates later in Settings.">
        <TaxForm />
      </StepShell>
    </Card>
  );
}
