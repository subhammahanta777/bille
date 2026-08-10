import "server-only";

/**
 * The free-tier cap, and everything that reads a business's plan.
 *
 * The rule the owner set: a `free` business may issue **one invoice per
 * calendar month**; `paid` lifts it. Two deliberate softenings live here rather
 * than at the call sites, so every caller inherits them:
 *
 *  1. **Only invoices count, and only issued ones.** Estimates, credit notes
 *     and drafts are unlimited on every tier — the cap is on the thing the
 *     product charges for, an issued invoice, not on trying the product.
 *  2. **The cap is only *enforced* when billing is live** (`billingEnabled()`).
 *     A deployment with no Stripe keys still computes and shows the quota, but
 *     `canIssueInvoice` never refuses — blocking someone from a paid feature
 *     they have no way to buy is worse than letting the free tier run wide
 *     until there is a checkout to send them to.
 *
 * Counted by `createdAt`, the server's own clock, not by the invoice's
 * `issueDate`, which the user picks — otherwise a free account issues twelve
 * invoices in January all dated to different months.
 */

import { and, count, eq, gte, isNotNull } from "drizzle-orm";

import { db } from "@/db/client";
import { businesses, documents, type Business } from "@/db/schema";
import { billingEnabled } from "@/env";

export type Plan = "free" | "paid";

/** Invoices a free business may issue per calendar month. */
export const FREE_MONTHLY_INVOICE_LIMIT = 1;

export function isPaidPlan(plan: string): boolean {
  return plan === "paid";
}

/** First instant of the current calendar month, UTC. */
function startOfMonthUtc(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

export interface QuotaStatus {
  plan: Plan;
  /** Issued invoices this calendar month. */
  usedThisMonth: number;
  /** `null` means unlimited (paid tier). */
  limit: number | null;
  /** `true` when another invoice may be issued right now. */
  canIssue: boolean;
  /** Whether the cap is actually enforced, or merely displayed. */
  enforced: boolean;
}

/**
 * How much of this month's free allowance a business has used, and whether it
 * may issue another invoice. Safe to call for display anywhere — it does not
 * decide policy on its own beyond reading the plan and counting.
 */
export async function invoiceQuotaStatus(
  businessId: string,
  now: Date = new Date(),
): Promise<QuotaStatus> {
  const [business] = await db
    .select({ plan: businesses.plan })
    .from(businesses)
    .where(eq(businesses.id, businessId))
    .limit(1);

  const plan: Plan = isPaidPlan(business?.plan ?? "free") ? "paid" : "free";
  const enforced = billingEnabled();

  if (plan === "paid") {
    return { plan, usedThisMonth: 0, limit: null, canIssue: true, enforced };
  }

  const [row] = await db
    .select({ n: count() })
    .from(documents)
    .where(
      and(
        eq(documents.businessId, businessId),
        eq(documents.documentType, "invoice"),
        isNotNull(documents.number),
        gte(documents.createdAt, startOfMonthUtc(now)),
      ),
    );

  const usedThisMonth = row?.n ?? 0;
  // Under the limit lets them through; over it only stops them when there is a
  // checkout to upgrade at. No billing configured → nudge, never a wall.
  const withinLimit = usedThisMonth < FREE_MONTHLY_INVOICE_LIMIT;

  return {
    plan,
    usedThisMonth,
    limit: FREE_MONTHLY_INVOICE_LIMIT,
    canIssue: withinLimit || !enforced,
    enforced,
  };
}

export interface IssueGate {
  allowed: boolean;
  /** Present only when refused — a message safe to show the user. */
  reason?: string;
  status: QuotaStatus;
}

/**
 * The gate the issue path calls before allocating a number. Refuses only a
 * `free` business that has spent this month's invoice *and* has a way to
 * upgrade; otherwise it lets the issue proceed and lets the UI do the nudging.
 */
export async function canIssueInvoice(
  businessId: string,
  now: Date = new Date(),
): Promise<IssueGate> {
  const status = await invoiceQuotaStatus(businessId, now);

  if (status.canIssue) return { allowed: true, status };

  return {
    allowed: false,
    reason:
      "Your free plan covers one invoice a month, and this month's is issued. Upgrade to issue more.",
    status,
  };
}

/** The current plan for a loaded business row, normalized. */
export function planOf(business: Pick<Business, "plan">): Plan {
  return isPaidPlan(business.plan) ? "paid" : "free";
}
