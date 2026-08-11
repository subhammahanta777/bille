import type { Metadata } from "next";
import Link from "next/link";

import { PricingTiers } from "@/components/billing/pricing-tiers";
import { billingEnabled } from "@/env";
import { getCurrentUser } from "@/lib/auth";
import { planOf } from "@/lib/billing/plan";
import { db } from "@/db/client";
import { businesses } from "@/db/schema";
import { eq } from "drizzle-orm";

export const metadata: Metadata = {
  title: "Pricing — Finvoyce",
  description: "Free for one invoice a month. $1 a month for unlimited. No trial, no card to start.",
};

export const dynamic = "force-dynamic";

/**
 * `/pricing` — public, and reachable while signed in too (it is listed in the
 * proxy's self-gated paths, so neither direction is redirected). The tier a
 * visitor is offered depends on who they are: a stranger gets "Get started", a
 * free account gets the upgrade, a paid account sees which plan it is on.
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
      <header className="mx-auto flex w-full max-w-[840px] items-center justify-between px-lg pt-lg">
        <Link href="/" className="font-display text-body-strong text-ink">
          Finvoyce
        </Link>
        {user ? (
          <Link href="/dashboard" className="text-caption text-action">
            Dashboard
          </Link>
        ) : (
          <Link href="/login" className="text-caption text-action">
            Sign in
          </Link>
        )}
      </header>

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
          Prices in the currency shown. Cancel anytime — your data stays yours.
        </p>
      </main>
    </div>
  );
}
