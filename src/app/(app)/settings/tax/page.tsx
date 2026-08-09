import type { Metadata } from "next";

import { PageHeader, TextLink } from "@/components/ui";
import { currentUserCan, requireUser } from "@/lib/auth";
import { formatTaxRateLines } from "@/lib/settings/schema";
import { getSettings } from "@/lib/settings/queries";

import { TaxForm } from "./tax-form";

export const metadata: Metadata = {
  title: "Tax settings",
  description: "Local tax and VAT rates, and the fiscal year start date.",
};

export const dynamic = "force-dynamic";

/**
 * `/settings/tax` — §5's "configuration of local tax and VAT rates and the
 * fiscal year start date".
 *
 * Reading is open to any signed-in user — a team member drafting a document
 * needs to see the rate that will apply. Saving is `manage_tax_settings`,
 * which §3's own example makes ungrantable to a team member; the action checks
 * again regardless of what this page renders.
 */
export default async function TaxSettingsPage() {
  await requireUser();

  const [settings, canEdit] = await Promise.all([
    getSettings(),
    currentUserCan("manage_tax_settings"),
  ]);

  return (
    <>
      <PageHeader
        eyebrow={
          <TextLink href="/settings" className="text-caption">
            ← Settings
          </TextLink>
        }
        title="Tax"
        subtitle="The rate a document starts from, the rates the editor can offer, and your fiscal year."
      />

      <TaxForm
        canEdit={canEdit}
        values={{
          defaultTaxRatePercent: settings?.defaultTaxRatePercent ?? "20",
          taxNote: settings?.taxNote ?? "",
          fiscalYearStartMonth: settings?.fiscalYearStartMonth ?? 4,
          fiscalYearStartDay: settings?.fiscalYearStartDay ?? 6,
          taxRates: formatTaxRateLines(settings?.taxRates),
        }}
      />
    </>
  );
}
