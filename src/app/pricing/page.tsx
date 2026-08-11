import type { Metadata } from "next";

import { PricingTiers } from "@/components/billing/pricing-tiers";
import { ProductionFooter, ProductionNav } from "@/components/landing/landing-options";
import { billingEnabled } from "@/env";
import { getCurrentUser } from "@/lib/auth";
import { planOf } from "@/lib/billing/plan";
import { db } from "@/db/client";
import { businesses } from "@/db/schema";
import { eq } from "drizzle-orm";

export const metadata: Metadata = {
  title: "Pricing",
  description: "Free for one invoice a month. $1 a month for unlimited. No trial, no card to start.",
};

export const dynamic = "force-dynamic";

/**
 * `/pricing` — public, and reachable while signed in too (it is listed in the
 * proxy's self-gated paths, so neither direction is redirected). The tier a
 * visitor is offered depends on who they are: a stranger gets "Get started", a
 * free account gets the upgrade, a paid account sees which plan it is on.
 *
 * The header and footer are the landing page's own components, not private
 * copies: this page used to carry a 45px centred Tailwind header of its own
 * against the landing's 72px full-bleed one, and two implementations of the
 * same bar will always drift. The consequence is that `/pricing` inherits the
 * landing's typeface and palette, which is a seam worth accepting to keep the
 * two in lockstep.
 */
export default async function PricingPage() {
  const user = await getCurrentUser();

  let currentPlan = null;
  if (user) {
    const [business] = await db
      .select({ plan: businesses.plan })
      .from(businesses)
      .where(eq(businesses.id, user.businessId))
      .limit(1);
    currentPlan = planOf(business ?? { plan: "free" });
  }

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <ProductionNav />

      <main className="mx-auto w-full max-w-[840px] flex-1 px-lg py-xxl">
        <div className="text-center">
          <h1 className="font-display text-display-lg text-ink">Simple pricing</h1>
          <p className="mx-auto mt-sm max-w-[46ch] text-lead text-ink-muted-80">
            Start free — one invoice a month, no card. Go unlimited for a dollar when you outgrow it.
          </p>
        </div>

        <div className="mt-xl">
          <PricingTiers
            currentPlan={currentPlan}
            billingLive={billingEnabled()}
            signUpHref="/setup"
          />
        </div>

        <p className="mt-xl text-center text-caption text-ink-muted-48">
          Plans are billed in US dollars. The currency on your invoices is a separate setting. Cancel anytime — your data stays yours.
        </p>
      </main>

      <ProductionFooter />
    </div>
  );
}
