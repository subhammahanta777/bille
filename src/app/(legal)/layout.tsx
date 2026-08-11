import Link from "next/link";

import { TextLink } from "@/components/ui";
import { LEGAL } from "@/lib/legal";

const PAGES = [
  { href: "/terms", label: "Terms" },
  { href: "/privacy", label: "Privacy" },
  { href: "/refunds", label: "Cancellation & Refund" },
  { href: "/support", label: "Support" },
];

/**
 * Readable prose shell for the public compliance pages. Indexable (unlike the
 * client-facing `(public)` shell) — Stripe's reviewer and search both need to
 * reach these.
 */
export default function LegalLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <header className="mx-auto flex w-full max-w-[720px] items-center justify-between px-lg pt-lg">
        <Link href="/" className="font-display text-body-strong text-ink">
          {LEGAL.productName}
        </Link>
        <nav className="flex flex-wrap items-center gap-md text-caption">
          {PAGES.map((p) => (
            <TextLink key={p.href} href={p.href} className="text-ink-muted-80">
              {p.label}
            </TextLink>
          ))}
        </nav>
      </header>

      <main className="mx-auto w-full max-w-[720px] flex-1 px-lg py-xxl">
        <article className="text-body text-ink-muted-80 [&_h1]:font-display [&_h1]:text-display-md [&_h1]:text-ink [&_h2]:mt-xl [&_h2]:font-display [&_h2]:text-body-strong [&_h2]:text-ink [&_p]:mt-sm [&_ul]:mt-sm [&_ul]:list-disc [&_ul]:pl-lg [&_li]:mt-xxs">
          {children}
        </article>
      </main>

      <footer className="bg-canvas-parchment px-lg py-lg text-center text-fine-print text-ink-muted-48">
        {LEGAL.productName} — self-hosted invoicing and business management.
      </footer>
    </div>
  );
}
