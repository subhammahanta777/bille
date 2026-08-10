import type { Metadata } from "next";

import { PricingTiers } from "@/components/billing/pricing-tiers";
import { Card, CardHeader, PageHeader } from "@/components/ui";
import { billingEnabled } from "@/env";
import { requireUser } from "@/lib/auth";
import { invoiceQuotaStatus } from "@/lib/billing/plan";

export const metadata: Metadata = {
  title: "Plan and billing — Bille",
  description: "Your plan, this month's usage, and how to upgrade.",
};

export const dynamic = "force-dynamic";

/**
 * `/settings/billing` — the plan a business is on, what it has used this month,
 * and the way to change it. Readable by any signed-in user; only an owner can
 * actually start an upgrade (the checkout route enforces that), so a team member
 * sees the state without a button that would 404 for them.
 */
export default async function BillingSettingsPage() {
  const user = await requireUser();
  const quota = await invoiceQuotaStatus(user.businessId);

  return (
    <>
      <PageHeader title="Plan and billing" subtitle="What you are on, and what you have used." />

      <div className="flex flex-col gap-lg">
        <Card>
          <CardHeader
            title={quota.plan === "paid" ? "Unlimited plan" : "Free plan"}
            description={
              quota.plan === "paid"
                ? "Issue as many invoices as you like."
                : quota.enforced
                  ? "One invoice a month. Upgrade below for unlimited."
                  : "One invoice a month once billing is switched on; unlimited for now."
            }
          />
          {quota.plan === "free" ? (
            <p className="mt-md text-body text-ink">
              <span className="font-display text-display-md text-ink">{quota.usedThisMonth}</span>
              <span className="text-ink-muted-80"> of {quota.limit} used this month</span>
            </p>
          ) : null}
        </Card>

        <PricingTiers currentPlan={quota.plan} billingLive={billingEnabled()} signUpHref="/pricing" />
      </div>
    </>
  );
}
