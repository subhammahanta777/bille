import type { Metadata } from "next";

import { TextLink } from "@/components/ui";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = { title: "Support" };

export default function SupportPage() {
  return (
    <>
      <h1>Support</h1>
      <p>
        Need help with {LEGAL.productName}? Reach us and we will get back to you as soon as we can.
      </p>

      <h2>Contact</h2>
      <ul>
        <li>
          Email: <TextLink href={`mailto:${LEGAL.supportEmail}`}>{LEGAL.supportEmail}</TextLink>
        </li>
        <li>Phone: {LEGAL.phone}</li>
      </ul>

      <h2>Registered address</h2>
      <p>{LEGAL.businessName}</p>
      <p>{LEGAL.address}</p>

      <p className="mt-xl text-caption text-ink-muted-48">Last updated {LEGAL.lastUpdated}.</p>
    </>
  );
}
