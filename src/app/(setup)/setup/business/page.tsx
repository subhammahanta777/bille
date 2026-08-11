import type { Metadata } from "next";

import { Card } from "@/components/ui";
import { requireWizardAccess } from "@/lib/accounts/setup";

import { StepShell } from "../step-shell";
import { BusinessForm } from "./business-form";

export const metadata: Metadata = { title: "Business details — Finvoyce setup" };

export default async function SetupBusinessPage() {
  await requireWizardAccess();

  return (
    <Card padding="lg">
      <StepShell step={1} title="Business details" description="This appears on every document you send.">
        <BusinessForm />
      </StepShell>
    </Card>
  );
}
