import type { Metadata } from "next";

import { TextLink } from "@/components/ui";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = { title: "Terms of Service" };

export default function TermsPage() {
  return (
    <>
      <h1>Terms of Service</h1>
      <p>
        These terms govern your use of {LEGAL.productName} (&ldquo;the Service&rdquo;), operated by{" "}
        {LEGAL.businessName}. By creating an account or using the Service you agree to them.
      </p>

      <h2>The Service</h2>
      <p>
        {LEGAL.productName} is invoicing and business-management software: it lets you create
        invoices, estimates and related documents, track payments, and manage clients, products and
        expenses. We may change or improve features over time.
      </p>

      <h2>Accounts</h2>
      <p>
        You are responsible for the activity under your account and for keeping your credentials
        secure. You must provide accurate information and use the Service only for lawful purposes.
      </p>

      <h2>Plans and billing</h2>
      <p>
        The Service offers a free tier and a paid subscription. Paid subscriptions renew
        automatically each billing period until cancelled. Prices are shown at checkout in the
        currency listed there.
      </p>

      <h2>Cancellation and refunds</h2>
      <p>
        You can cancel your subscription at any time; see our{" "}
        <TextLink href="/refunds">Cancellation &amp; Refund Policy</TextLink> for how cancellations
        and refunds are handled.
      </p>

      <h2>Your data</h2>
      <p>
        Your business and client data remains yours. You can export it at any time. Our handling of
        personal data is described in our <TextLink href="/privacy">Privacy Policy</TextLink>.
      </p>

      <h2>Availability and liability</h2>
      <p>
        The Service is provided &ldquo;as is&rdquo; without warranties of any kind. To the extent
        permitted by law, {LEGAL.businessName} is not liable for indirect or consequential damages,
        and our total liability is limited to the amount you paid for the Service in the twelve
        months before the claim.
      </p>

      <h2>Changes</h2>
      <p>
        We may update these terms. Material changes will be reflected by the date below, and
        continued use of the Service means you accept the updated terms.
      </p>

      <h2>Contact</h2>
      <p>
        Questions? Email <TextLink href={`mailto:${LEGAL.supportEmail}`}>{LEGAL.supportEmail}</TextLink>{" "}
        or see our <TextLink href="/support">Support</TextLink> page.
      </p>

      <p className="mt-xl text-caption text-ink-muted-48">Last updated {LEGAL.lastUpdated}.</p>
    </>
  );
}
