import type { Metadata } from "next";

import { TextLink } from "@/components/ui";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = { title: "Cancellation & Refund Policy" };

export default function RefundsPage() {
  return (
    <>
      <h1>Cancellation &amp; Refund Policy</h1>
      <p>
        This policy explains how you cancel a {LEGAL.productName} subscription and how refunds are
        handled.
      </p>

      <h2>Cancelling</h2>
      <p>
        You can cancel your subscription at any time from your account&rsquo;s billing settings.
        Cancellation stops the next renewal; you keep access to paid features until the end of the
        billing period you have already paid for.
      </p>

      <h2>Refunds</h2>
      <p>
        Subscriptions are billed in advance for each period. Because the paid tier is a low-cost,
        cancel-anytime plan, we do not refund partial or unused periods once a billing period has
        started. If you were charged in error, or a technical problem on our side prevented you from
        using the Service, email us within 7 days of the charge and we will make it right, including
        a full refund where warranted.
      </p>

      <h2>How to request a refund</h2>
      <p>
        Email <TextLink href={`mailto:${LEGAL.supportEmail}`}>{LEGAL.supportEmail}</TextLink> from
        the address on your account, with the charge date and reason. Approved refunds are returned
        to your original payment method, typically within 5–10 business days depending on your bank
        or card issuer.
      </p>

      <h2>Contact</h2>
      <p>
        {LEGAL.businessName} — <TextLink href="/support">Support</TextLink>,{" "}
        <TextLink href={`mailto:${LEGAL.supportEmail}`}>{LEGAL.supportEmail}</TextLink>.
      </p>

      <p className="mt-xl text-caption text-ink-muted-48">Last updated {LEGAL.lastUpdated}.</p>
    </>
  );
}
