import type { Metadata } from "next";

import { PageHeader, TextLink } from "@/components/ui";
import { currentUserCan, requireUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings/queries";

import { BusinessForm, type BusinessFieldValues } from "./business-form";

export const metadata: Metadata = {
  title: "Business details",
  description: "Business name, contact details, address and tax identifiers.",
};

export const dynamic = "force-dynamic";

/** Null becomes "" so every control is a controlled string from the first render. */
function value(input: string | null | undefined): string {
  return input ?? "";
}

/**
 * `/settings/business` — §5's "business details settings".
 *
 * Reading is open to any signed-in user: the invoice a team member writes
 * carries this header whether or not they may edit it, and hiding it would only
 * mean they cannot check it before sending. Saving is `manage_settings`, checked
 * again inside the action.
 */
export default async function BusinessSettingsPage() {
  await requireUser();

  const [settings, canEdit] = await Promise.all([
    getSettings(),
    currentUserCan("manage_settings"),
  ]);

  const values: BusinessFieldValues = {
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
  };

  return (
    <>
      <PageHeader
        eyebrow={
          <TextLink href="/settings" className="text-caption">
            ← Settings
          </TextLink>
        }
        title="Business details"
        subtitle="Your name, contact details and tax identifiers, and how they print on a document."
      />

      <BusinessForm values={values} canEdit={canEdit} />

      <p className="mt-lg max-w-[68ch] text-caption text-ink-muted-48">
        Your logo and the visual styling of the document live in{" "}
        <TextLink href="/settings/branding">branding and themes</TextLink>. Currency, payment terms
        and the default notes are in <TextLink href="/settings">document defaults</TextLink>.
      </p>
    </>
  );
}
