import Link from "next/link";

import { invoiceQuotaStatus } from "@/lib/billing/plan";

/**
 * The list-level counterpart to `InvoiceUpgradeNudge`: where that one waits for
 * a first issued invoice to exist, this one sits ambiently at the top of the
 * invoice list so a free business learns the one-a-month cap *before* it hits
 * the wall, not by slamming into it. Renders nothing for paid — there is no cap
 * to surface — so it is safe to drop in unconditionally.
 */
export async function QuotaBanner({ businessId }: { businessId: string }) {
  const quota = await invoiceQuotaStatus(businessId);
  if (quota.plan !== "free") return null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-sm rounded-sm border border-hairline bg-canvas-parchment px-md py-sm">
      <p className="text-caption text-ink">
        {quota.usedThisMonth} of {quota.limit} free{" "}
        {quota.limit === 1 ? "invoice" : "invoices"} used this month.
      </p>
      <Link href="/settings/billing" className="text-caption-strong text-action">
        See plans →
      </Link>
    </div>
  );
}
