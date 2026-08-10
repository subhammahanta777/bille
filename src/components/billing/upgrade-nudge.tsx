import Link from "next/link";

import { invoiceQuotaStatus } from "@/lib/billing/plan";
import type { DocumentType, DocumentStatus } from "@/lib/documents/types";

/**
 * The nudge the owner asked for: pricing surfaces *after* the first invoice
 * exists, not before. It renders only on an issued invoice belonging to a free
 * business — the moment someone has felt the product work is the moment the
 * upgrade makes sense, and never on a draft or on a paid account.
 *
 * A server component: it reads the plan and this month's usage itself, so the
 * pages that show it (the invoice detail view today, more later) only have to
 * drop it in with the document's type and status.
 */
export async function InvoiceUpgradeNudge({
  businessId,
  documentType,
  status,
}: {
  businessId: string;
  documentType: DocumentType;
  status: DocumentStatus;
}) {
  if (documentType !== "invoice" || status === "draft") return null;

  const quota = await invoiceQuotaStatus(businessId);
  if (quota.plan !== "free") return null;

  const spent = quota.limit !== null && quota.usedThisMonth >= quota.limit;

  return (
    <div className="flex flex-wrap items-center justify-between gap-sm rounded-sm border border-hairline bg-canvas-parchment px-md py-sm">
      <p className="text-caption text-ink">
        {spent ? (
          <>You have used this month&rsquo;s free invoice. </>
        ) : (
          <>You&rsquo;re on the free plan — one invoice a month. </>
        )}
        <span className="text-ink-muted-80">Go unlimited for $1 a month.</span>
      </p>
      <Link href="/settings/billing" className="text-caption-strong text-action">
        See plans →
      </Link>
    </div>
  );
}
