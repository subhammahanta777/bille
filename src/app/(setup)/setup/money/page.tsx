import type { Metadata } from "next";

import { Card } from "@/components/ui";
import { requireWizardAccess } from "@/lib/accounts/setup";

import { StepShell } from "../step-shell";
import { MoneyForm } from "./money-form";

export const metadata: Metadata = { title: "Currency — Finvoyce setup" };

export default async function SetupMoneyPage() {
  await requireWizardAccess();

  return (
    <Card padding="lg">
      <StepShell step={2} title="Currency and locale" description="Applies to new documents by default.">
        <MoneyForm />
      </StepShell>
    </Card>
  );
}
