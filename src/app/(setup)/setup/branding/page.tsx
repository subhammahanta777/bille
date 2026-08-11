import type { Metadata } from "next";

import { Card } from "@/components/ui";
import { requireWizardAccess } from "@/lib/accounts/setup";
import { listThemes } from "@/lib/settings/queries";

import { StepShell } from "../step-shell";
import { BrandingForm } from "./branding-form";

export const metadata: Metadata = { title: "Logo and theme — Finvoyce setup" };

export default async function SetupBrandingPage() {
  await requireWizardAccess();
  const themes = await listThemes();

  return (
    <Card padding="lg">
      <StepShell
        step={5}
        title="Logo and theme"
        description="Optional — both can be added or changed later in Settings."
      >
        <BrandingForm themes={themes} />
      </StepShell>
    </Card>
  );
}
