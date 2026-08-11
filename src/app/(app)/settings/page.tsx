import type { Metadata } from "next";

import { Card, CardHeader, PageHeader, TextLink } from "@/components/ui";
import { currentUserCan, requireUser } from "@/lib/auth";
import { formatTaxRateLines } from "@/lib/settings/schema";
import { getNumberingSchemes, getSettings } from "@/lib/settings/queries";

import {
  BusinessDetailsForm,
  DocumentDefaultsForm,
  NumberingForm,
  PaymentSettingsForm,
  TaxSettingsForm,
} from "./settings-forms";

export const metadata: Metadata = {
  title: "Settings",
  description: "Business details, payment options, tax and document defaults.",
};

export const dynamic = "force-dynamic";

/** Empty string rather than null, so every control is a controlled default. */
function value(input: string | null | undefined): string {
  return input ?? "";
}

/**
 * `/settings` — the configuration area §5 describes.
 *
 * Reading is open to any signed-in user (the document editor needs these values
 * anyway); each section's *save* asks for its own permission, so a team member
 * sees the tax rate that will be applied to their invoice and cannot change it.
 */
export default async function SettingsPage() {
  await requireUser();

  const [settings, schemes, canManage, canPayments, canTax] = await Promise.all([
    getSettings(),
    getNumberingSchemes(),
    currentUserCan("manage_settings"),
    currentUserCan("manage_payment_settings"),
    currentUserCan("manage_tax_settings"),
  ]);

  return (
    <>
      <PageHeader
        title="Settings"
        subtitle="Business details, how you get paid, tax, and what a new document starts from."
      />

      <div className="mb-lg flex flex-wrap gap-md">
        <TextLink href="/settings/business">Business details →</TextLink>
        <TextLink href="/settings/payments">Payment options →</TextLink>
        <TextLink href="/settings/tax">Tax →</TextLink>
        <TextLink href="/settings/numbering">Numbering →</TextLink>
        <TextLink href="/settings/branding">Branding and themes →</TextLink>
        <TextLink href="/settings/team">Team and devices →</TextLink>
        <TextLink href="/settings/email">Email delivery →</TextLink>
        <TextLink href="/settings/billing">Plan and billing →</TextLink>
        <TextLink href="/exports">Exports and backups →</TextLink>
      </div>

      <div className="flex flex-col gap-lg">
        <BusinessDetailsForm
          canEdit={canManage}
          values={{
            businessName: value(settings?.businessName),
            legalName: value(settings?.legalName),
            contactEmail: value(settings?.contactEmail),
            contactPhone: value(settings?.contactPhone),
            website: value(settings?.website),
            addressLine1: value(settings?.addressLine1),
            addressLine2: value(settings?.addressLine2),
            city: value(settings?.city),
            region: value(settings?.region),
            postalCode: value(settings?.postalCode),
            country: value(settings?.country),
            taxNumber: value(settings?.taxNumber),
            companyRegistrationNumber: value(settings?.companyRegistrationNumber),
            additionalTaxIdentifier: value(settings?.additionalTaxIdentifier),
          }}
        />

        <PaymentSettingsForm
          canEdit={canPayments}
          values={{
            bankAccountName: value(settings?.bankAccountName),
            bankName: value(settings?.bankName),
            bankAccountNumber: value(settings?.bankAccountNumber),
            bankSortCode: value(settings?.bankSortCode),
            bankIban: value(settings?.bankIban),
            bankBic: value(settings?.bankBic),
            bankAddress: value(settings?.bankAddress),
            paypalEmail: value(settings?.paypalEmail),
            cardPaymentInstructions: value(settings?.cardPaymentInstructions),
            paymentInstructions: value(settings?.paymentInstructions),
          }}
          flags={{
            acceptsBankTransfer: settings?.acceptsBankTransfer ?? true,
            acceptsCard: settings?.acceptsCard ?? false,
            acceptsPaypal: settings?.acceptsPaypal ?? false,
            acceptsCash: settings?.acceptsCash ?? false,
            acceptsCheque: settings?.acceptsCheque ?? false,
          }}
        />

        <TaxSettingsForm
          canEdit={canTax}
          values={{
            defaultTaxRatePercent: settings?.defaultTaxRatePercent ?? "20",
            taxNote: value(settings?.taxNote),
            fiscalYearStartMonth: settings?.fiscalYearStartMonth ?? 4,
            fiscalYearStartDay: settings?.fiscalYearStartDay ?? 6,
            taxRates: formatTaxRateLines(settings?.taxRates),
          }}
        />

        <DocumentDefaultsForm
          canEdit={canManage}
          values={{
            defaultCurrency: settings?.defaultCurrency ?? "GBP",
            defaultLocale: settings?.defaultLocale ?? "en-GB",
            timezone: settings?.timezone ?? "Europe/London",
            defaultPaymentTermsDays: settings?.defaultPaymentTermsDays ?? 14,
            defaultNotes: value(settings?.defaultNotes),
            defaultFooterText: value(settings?.defaultFooterText),
          }}
        />

        <NumberingForm schemes={schemes} canEdit={canManage} />

        <Card tone="parchment">
          <CardHeader
            title="Email delivery and integrations"
            description="Delivery settings and optional accounting connections."
          />
          <p className="mt-md max-w-[64ch] text-body text-ink-muted-80">
            Configure document delivery and reminders under <TextLink href="/settings/email">email delivery</TextLink>.
            Account verification, invitations, and password resets use Finvoyce&apos;s platform mail service.
          </p>
        </Card>
      </div>
    </>
  );
}
