import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { InvoiceBuilder } from "@/components/landing/invoice-builder";
import { ButtonLink } from "@/components/ui";
import { googleSsoConfigured } from "@/env";
import { getSession } from "@/lib/auth";
import { todayIso } from "@/lib/documents/types";

export const metadata: Metadata = {
  title: "Bille — Self-hosted invoicing and business management",
  description:
    "Build an invoice free, no account needed — then keep it: professional invoices with paid, unpaid and overdue tracking, recurring billing, clients, products and expenses, self-hosted.",
};

const FEATURES = [
  {
    title: "Invoices, sent in minutes",
    body: "Branded, professional invoices with sequential numbering, line items, discounts and tax computed automatically.",
  },
  {
    title: "Paid, unpaid, overdue — at a glance",
    body: "Every document tracks its status, and overdue is derived automatically the moment a due date passes unpaid.",
  },
  {
    title: "Recurring billing",
    body: "Define an invoice once and let it generate and send itself on schedule, weekly, monthly or quarterly.",
  },
  {
    title: "Clients and products, reused everywhere",
    body: "Save a client or catalog item once and pull it into any invoice, estimate or credit note without retyping it.",
  },
  {
    title: "Expense tracking",
    body: "Record vendor, amount and category so reporting reflects net position, not just what you billed.",
  },
  {
    title: "Financial reporting",
    body: "A dashboard of totals invoiced, paid and outstanding, filterable by period and status.",
  },
];

/**
 * `/`.
 *
 * `src/proxy.ts` already sends a confirmed session straight to `/dashboard`
 * before this ever renders — this page's own `getSession()` check exists only
 * as a backstop for a deployment that bypasses the proxy, the same pattern
 * `/login` uses. In the normal path this component only ever renders for a
 * signed-out visitor.
 *
 * The `?demo=1` escape hatch is honoured here as well as in the proxy, for the
 * same reason and with the same test: a backstop that ignored it would make the
 * proxy's exemption dead code, since one of the two would always bounce.
 */
export default async function LandingPage({ searchParams }: PageProps<"/">) {
  const { demo } = await searchParams;

  if (demo !== "1" && (await getSession())) {
    redirect("/dashboard");
  }

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <main className="flex flex-1 flex-col">
        {/*
          Hero — light canvas, kept short. It used to fill the viewport, which
          is the wrong trade now that the builder below it is the actual pitch:
          the fastest way to explain the product is to let someone use it, so
          the hero's job is to be read on the way past, not to hold the fold.
        */}
        <section className="flex flex-col items-center px-lg py-xl text-center">
          <h1 className="font-display text-hero-display text-ink">Bille</h1>
          <p className="mt-sm max-w-[46ch] text-lead text-ink-muted-80">
            Self-hosted invoicing and business management — invoices, recurring billing, clients,
            expenses and reporting, on your own infrastructure.
          </p>
          <div className="mt-lg flex flex-wrap items-center justify-center gap-sm">
            {/*
              Both secondary: the primary action on this page is the builder's
              own "Download this invoice", and a second filled pill above it
              would compete with the thing it is trying to send people to.
            */}
            <ButtonLink href="/setup" variant="secondary">
              Sign up
            </ButtonLink>
            <ButtonLink href="/login" variant="secondary">
              Sign in
            </ButtonLink>
          </div>
        </section>

        {/*
          The builder — the primary call to action, and deliberately above the
          feature list: a working invoice you can type into argues for the
          product better than six paragraphs describing one.
        */}
        <section className="px-lg pb-xxl">
          <div className="mx-auto max-w-[1200px]">
            <InvoiceBuilder googleEnabled={googleSsoConfigured()} todayIso={todayIso()} />
          </div>
        </section>

        {/* Feature tile — dark canvas, the real built feature list. */}
        <section className="bg-surface-tile-1 px-lg py-xxl">
          <div className="mx-auto max-w-[980px]">
            <h2 className="text-center font-display text-display-md text-on-dark">
              What you can do with it
            </h2>
            <dl className="mt-xl grid gap-lg sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map((feature) => (
                <div key={feature.title}>
                  <dt className="font-display text-body-strong text-on-dark">{feature.title}</dt>
                  <dd className="mt-xxs text-body text-body-muted">{feature.body}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>
      </main>

      <footer className="bg-canvas-parchment px-lg py-lg text-center text-fine-print text-ink-muted-48">
        Bille — self-hosted invoicing and business management.
      </footer>
    </div>
  );
}
