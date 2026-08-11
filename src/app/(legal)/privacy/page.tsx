import type { Metadata } from "next";

import { TextLink } from "@/components/ui";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = { title: "Privacy Policy" };

export default function PrivacyPage() {
  return (
    <>
      <h1>Privacy Policy</h1>
      <p>
        This policy describes what personal information {LEGAL.productName}, operated by{" "}
        {LEGAL.businessName}, collects, how it is used, who it is shared with, and how it is
        protected.
      </p>

      <h2>Information we collect</h2>
      <ul>
        <li>
          <strong>Account details</strong> — your name, email address and business details you
          enter when signing up.
        </li>
        <li>
          <strong>Business content</strong> — the invoices, clients, products and expenses you
          create in the Service.
        </li>
        <li>
          <strong>Payment information</strong> — subscription payments are processed by Stripe. We
          do not store your full card details; Stripe handles them under its own policies.
        </li>
        <li>
          <strong>Usage and technical data</strong> — basic logs (such as IP address and browser
          type) needed to operate and secure the Service.
        </li>
      </ul>

      <h2>How we use it</h2>
      <p>
        We use this information to provide and maintain the Service, process payments, respond to
        support requests, and keep the Service secure. We do not sell your personal information.
      </p>

      <h2>Who we share it with</h2>
      <p>
        We share data only with service providers that help us run the Service — for example Stripe
        for payments and our hosting and email providers — and only as needed for them to perform
        that role, or where required by law.
      </p>

      <h2>Security</h2>
      <p>
        We use industry-standard measures — encryption in transit, access controls and regular
        updates — to safeguard your information. No system is perfectly secure, but we work to
        protect your data and to notify you of any breach affecting it as required by law.
      </p>

      <h2>Your rights</h2>
      <p>
        You can access, export or delete your data from within the Service, or by contacting us.
        We retain your information for as long as your account is active and as needed to meet legal
        obligations.
      </p>

      <h2>Contact</h2>
      <p>
        Questions about your privacy? Email{" "}
        <TextLink href={`mailto:${LEGAL.supportEmail}`}>{LEGAL.supportEmail}</TextLink> or see our{" "}
        <TextLink href="/support">Support</TextLink> page.
      </p>

      <p className="mt-xl text-caption text-ink-muted-48">Last updated {LEGAL.lastUpdated}.</p>
    </>
  );
}
