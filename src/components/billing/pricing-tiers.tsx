import type { ReactNode } from "react";

import { Card } from "@/components/ui";

import type { Plan } from "@/lib/billing/plan";

/**
 * The two tiers, shown identically on the public `/pricing` page and inside
 * `/settings/billing`. Presentational and server-rendered: the only interactive
 * part is the upgrade control, which is a native `<form>` POST to
 * `/api/billing/checkout` — no client component, and it degrades to a plain
 * explanatory line when billing is not live yet.
 */

export interface PricingTiersProps {
  /** `null` for a signed-out visitor. */
  currentPlan: Plan | null;
  /** Whether Stripe is configured. When false, upgrading is not yet possible. */
  billingLive: boolean;
  /** Where a signed-out visitor's "Get started" goes. */
  signUpHref: string;
}

const FREE_FEATURES = [
  "Build and download invoices, estimates and more",
  "One issued invoice a month",
  "Clients, products and your own branding",
];

const PAID_FEATURES = [
  "Everything in Free, with no monthly limit",
  "Issue as many invoices as you need",
  "Cancel anytime — keep all your data",
];

export function PricingTiers({ currentPlan, billingLive, signUpHref }: PricingTiersProps) {
  const signedIn = currentPlan !== null;

  return (
    <div className="grid grid-cols-1 gap-lg sm:grid-cols-2">
      <Tier
        name="Free"
        price="$0"
        cadence="forever"
        tagline="Everything you need to send your first invoice."
        features={FREE_FEATURES}
        cta={
          currentPlan === "free" ? (
            <CurrentPlan />
          ) : signedIn ? null : (
            <PrimaryLink href={signUpHref}>Get started</PrimaryLink>
          )
        }
      />

      <Tier
        name="Unlimited"
        price="$1"
        cadence="per month"
        tagline="For when one invoice a month is not enough."
        features={PAID_FEATURES}
        featured
        cta={
          currentPlan === "paid" ? (
            <CurrentPlan />
          ) : !signedIn ? (
            <PrimaryLink href={signUpHref}>Get started</PrimaryLink>
          ) : billingLive ? (
            <form action="/api/billing/checkout" method="post">
              <button
                type="submit"
                className="inline-flex min-h-11 w-full items-center justify-center rounded-pill bg-ink px-lg text-button-utility text-on-dark transition-colors hover:bg-ink-muted-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
              >
                Upgrade — $1/month
              </button>
            </form>
          ) : (
            <p className="text-caption text-ink-muted-48">
              Card payments are being switched on. Check back shortly to upgrade.
            </p>
          )
        }
      />
    </div>
  );
}

function Tier({
  name,
  price,
  cadence,
  tagline,
  features,
  cta,
  featured = false,
}: {
  name: string;
  price: string;
  cadence: string;
  tagline: string;
  features: readonly string[];
  cta: ReactNode;
  featured?: boolean;
}) {
  return (
    <Card tone={featured ? "parchment" : undefined} className="flex flex-col gap-md">
      <div>
        <p className="text-caption-strong uppercase tracking-wide text-ink-muted-48">{name}</p>
        <p className="mt-xs flex items-baseline gap-xs">
          <span className="font-display text-display-md text-ink">{price}</span>
          <span className="text-caption text-ink-muted-80">{cadence}</span>
        </p>
        <p className="mt-xxs text-caption text-ink-muted-80">{tagline}</p>
      </div>

      <ul className="flex flex-col gap-xs">
        {features.map((feature) => (
          <li key={feature} className="flex items-start gap-xs text-body text-ink">
            <span aria-hidden="true" className="text-ink-muted-48">
              ✓
            </span>
            {feature}
          </li>
        ))}
      </ul>

      {cta ? <div className="mt-auto pt-sm">{cta}</div> : null}
    </Card>
  );
}

function PrimaryLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      className="inline-flex min-h-11 w-full items-center justify-center rounded-pill bg-ink px-lg text-button-utility text-on-dark transition-colors hover:bg-ink-muted-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
    >
      {children}
    </a>
  );
}

function CurrentPlan() {
  return (
    <p className="inline-flex min-h-11 w-full items-center justify-center rounded-pill border border-hairline text-button-utility text-ink-muted-48">
      Your current plan
    </p>
  );
}
