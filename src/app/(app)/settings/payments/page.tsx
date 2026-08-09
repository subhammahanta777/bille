import type { Metadata } from "next";

import { PageHeader, TextLink } from "@/components/ui";
import { currentUserCan, requireUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings/queries";

import { PaymentsForm, type PaymentTextField } from "./payments-form";

export const metadata: Metadata = {
  title: "Payment options",
  description: "Bank account details, accepted payment methods and payment instructions.",
};

export const dynamic = "force-dynamic";

/** Null becomes "" so every control is a controlled string from the first render. */
function value(input: string | null | undefined): string {
  return input ?? "";
}

/**
 * `/settings/payments` — §5's "configuration of bank account details and
 * supported payment methods … so that payment instructions can be embedded on
 * invoices".
 *
 * Reading is open to any signed-in user, same reasoning as the business
 * screen: a team member sending an invoice should be able to see what it will
 * say. Saving is `manage_payment_settings`, which §3's worked example makes
 * ungrantable to a team member — enforced again inside the action, not just by
 * the disabled fieldset here.
 */
export default async function PaymentsSettingsPage() {
  await requireUser();

  const [settings, canEdit] = await Promise.all([
    getSettings(),
    currentUserCan("manage_payment_settings"),
  ]);

  const values: Record<PaymentTextField, string> = {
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
  };

  return (
    <>
      <PageHeader
        eyebrow={
          <TextLink href="/settings" className="text-caption">
            ← Settings
          </TextLink>
        }
        title="Payment options"
        subtitle="How clients can pay you, and the details that print on a document."
      />

      <PaymentsForm
        values={values}
        flags={{
          acceptsBankTransfer: settings?.acceptsBankTransfer ?? true,
          acceptsCard: settings?.acceptsCard ?? false,
          acceptsPaypal: settings?.acceptsPaypal ?? false,
          acceptsCash: settings?.acceptsCash ?? false,
          acceptsCheque: settings?.acceptsCheque ?? false,
        }}
        canEdit={canEdit}
      />
    </>
  );
}
