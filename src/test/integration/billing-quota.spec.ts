/**
 * The free-tier invoice quota: what counts against a month, and what the gate
 * says.
 *
 * Enforcement itself (refusing the second invoice) only bites when Stripe is
 * configured, and the integration environment has no keys — `billingEnabled()`
 * is false here, so `canIssue` stays true even at the limit. That is the safety
 * property this suite pins down as much as the counting: a deployment with no
 * way to pay never blocks anyone. The counting semantics — invoices only,
 * issued only, this month only — are asserted directly.
 */
import { describe, expect, it } from "vitest";

import { db } from "@/db/client";
import { businesses, documents } from "@/db/schema";
import { invoiceQuotaStatus, planOf } from "@/lib/billing/plan";
import { eq } from "drizzle-orm";

import { createBusiness, createClient, createDocument } from "../support/fixtures";
import { todayIso } from "@/lib/documents/types";

describe("free-tier invoice quota", () => {
  it("counts only issued invoices from this month", async () => {
    const business = await createBusiness();
    const client = await createClient({ businessId: business.id });

    // Issued invoice this month — counts.
    await createDocument({
      businessId: business.id,
      clientId: client.id,
      documentType: "invoice",
      number: "INV-1",
      issueDate: todayIso(),
      totalMinor: 10_000,
    });
    // A draft invoice (no number) — does not count.
    await createDocument({
      businessId: business.id,
      clientId: client.id,
      documentType: "invoice",
      status: "draft",
      number: null,
      issueDate: todayIso(),
      totalMinor: 10_000,
    });
    // An issued estimate — a different type, never counts.
    await createDocument({
      businessId: business.id,
      clientId: client.id,
      documentType: "estimate",
      number: "EST-1",
      issueDate: todayIso(),
      totalMinor: 10_000,
    });

    const quota = await invoiceQuotaStatus(business.id);
    expect(quota.plan).toBe("free");
    expect(quota.usedThisMonth).toBe(1);
    expect(quota.limit).toBe(1);
    // No Stripe keys in this environment, so the cap is shown but never enforced.
    expect(quota.enforced).toBe(false);
    expect(quota.canIssue).toBe(true);
  });

  it("does not count an invoice created in a previous month", async () => {
    const business = await createBusiness();
    const client = await createClient({ businessId: business.id });
    const doc = await createDocument({
      businessId: business.id,
      clientId: client.id,
      documentType: "invoice",
      number: "INV-OLD",
      issueDate: todayIso(),
      totalMinor: 10_000,
    });
    // createdAt is not settable through the fixture, so move it directly.
    const lastMonth = new Date();
    lastMonth.setUTCMonth(lastMonth.getUTCMonth() - 1);
    await db.update(documents).set({ createdAt: lastMonth }).where(eq(documents.id, doc.id));

    const quota = await invoiceQuotaStatus(business.id);
    expect(quota.usedThisMonth).toBe(0);
  });

  it("treats a paid business as unlimited", async () => {
    const business = await createBusiness();
    await db.update(businesses).set({ plan: "paid" }).where(eq(businesses.id, business.id));

    const quota = await invoiceQuotaStatus(business.id);
    expect(quota.plan).toBe("paid");
    expect(quota.limit).toBeNull();
    expect(quota.canIssue).toBe(true);
  });

  it("planOf normalizes the stored plan string", () => {
    expect(planOf({ plan: "paid" })).toBe("paid");
    expect(planOf({ plan: "free" })).toBe("free");
    expect(planOf({ plan: "anything-else" })).toBe("free");
  });
});
