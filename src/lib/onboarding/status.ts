import "server-only";

/**
 * A new account's "getting started" state, computed from what it has actually
 * done — never from a flag someone has to remember to set. Each step is `done`
 * because the underlying rows exist: a client has been added, an invoice has
 * been issued. That means the checklist self-completes as the person uses the
 * product and can never drift out of sync with reality, and re-appears honestly
 * if, say, every client is later archived.
 *
 * The steps are ordered the way a first session actually goes: say who you are,
 * add someone to bill, send the invoice, then make it yours with a logo.
 */

import { and, count, eq, isNotNull } from "drizzle-orm";

import { db } from "@/db/client";
import { brandAssets, clients, documents, settings } from "@/db/schema";

export interface OnboardingStep {
  key: string;
  label: string;
  description: string;
  href: string;
  cta: string;
  done: boolean;
}

export interface OnboardingStatus {
  steps: OnboardingStep[];
  completed: number;
  total: number;
  allDone: boolean;
}

async function has(query: Promise<{ n: number }[]>): Promise<boolean> {
  const [row] = await query;
  return (row?.n ?? 0) > 0;
}

/**
 * Computes the checklist for one business in a single fan-out of counts. Cheap
 * enough to run on every dashboard render — four `count`s, each on an indexed
 * `business_id`.
 */
export async function getOnboardingStatus(businessId: string): Promise<OnboardingStatus> {
  const [businessNamed, hasClient, hasIssuedInvoice, hasLogo] = await Promise.all([
    db
      .select({ businessName: settings.businessName })
      .from(settings)
      .where(eq(settings.businessId, businessId))
      .limit(1)
      .then((rows) => Boolean(rows[0]?.businessName?.trim())),
    has(
      db
        .select({ n: count() })
        .from(clients)
        .where(and(eq(clients.businessId, businessId), eq(clients.isArchived, false))),
    ),
    has(
      db
        .select({ n: count() })
        .from(documents)
        .where(
          and(
            eq(documents.businessId, businessId),
            eq(documents.documentType, "invoice"),
            isNotNull(documents.number),
          ),
        ),
    ),
    has(db.select({ n: count() }).from(brandAssets).where(eq(brandAssets.businessId, businessId))),
  ]);

  const steps: OnboardingStep[] = [
    {
      key: "business",
      label: "Add your business details",
      description: "Your name and address — the top of every invoice.",
      href: "/settings/business",
      cta: "Add details",
      done: businessNamed,
    },
    {
      key: "client",
      label: "Add your first client",
      description: "Someone to bill. Reused on every document afterward.",
      href: "/clients/new",
      cta: "Add a client",
      done: hasClient,
    },
    {
      key: "invoice",
      label: "Create your first invoice",
      description: "Add the lines and issue it — that is the whole job.",
      href: "/invoices/new",
      cta: "New invoice",
      done: hasIssuedInvoice,
    },
    {
      key: "logo",
      label: "Add your logo",
      description: "Make the invoice look like you sent it.",
      href: "/settings/branding",
      cta: "Upload a logo",
      done: hasLogo,
    },
  ];

  const completed = steps.filter((step) => step.done).length;

  return { steps, completed, total: steps.length, allDone: completed === steps.length };
}
