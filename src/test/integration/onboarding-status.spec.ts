/**
 * The getting-started checklist reflects real rows, not a stored flag: each
 * step flips to done because the thing it asks for now exists, and the whole
 * card disappears (`allDone`) once the account is genuinely activated.
 */
import { describe, expect, it } from "vitest";

import { db } from "@/db/client";
import { settings } from "@/db/schema";
import { getOnboardingStatus } from "@/lib/onboarding/status";
import { todayIso } from "@/lib/documents/types";
import { eq } from "drizzle-orm";

import { createBrandAsset, createBusiness, createClient, createDocument } from "../support/fixtures";

function stepDone(status: Awaited<ReturnType<typeof getOnboardingStatus>>, key: string): boolean {
  return status.steps.find((s) => s.key === key)?.done ?? false;
}

describe("onboarding checklist", () => {
  it("starts with everything undone for a brand-new business", async () => {
    const business = await createBusiness();
    const status = await getOnboardingStatus(business.id);

    expect(status.allDone).toBe(false);
    expect(status.completed).toBe(0);
    expect(status.steps.map((s) => s.key)).toEqual(["business", "client", "invoice", "logo"]);
  });

  it("marks each step done as its underlying row appears", async () => {
    const business = await createBusiness();

    // settings rows are created by the app, not the business fixture — insert
    // a named one to satisfy the business-details step.
    await db.insert(settings).values({ businessId: business.id, businessName: "Harbourline" });
    const client = await createClient({ businessId: business.id });
    await createDocument({
      businessId: business.id,
      clientId: client.id,
      documentType: "invoice",
      number: "INV-1",
      issueDate: todayIso(),
      totalMinor: 10_000,
    });
    await createBrandAsset({ businessId: business.id });

    const status = await getOnboardingStatus(business.id);
    expect(stepDone(status, "business")).toBe(true);
    expect(stepDone(status, "client")).toBe(true);
    expect(stepDone(status, "invoice")).toBe(true);
    expect(stepDone(status, "logo")).toBe(true);
    expect(status.allDone).toBe(true);
  });

  it("does not count a draft invoice as the first issued one", async () => {
    const business = await createBusiness();
    const client = await createClient({ businessId: business.id });
    await createDocument({
      businessId: business.id,
      clientId: client.id,
      documentType: "invoice",
      status: "draft",
      number: null,
      issueDate: todayIso(),
      totalMinor: 10_000,
    });

    const status = await getOnboardingStatus(business.id);
    expect(stepDone(status, "client")).toBe(true);
    expect(stepDone(status, "invoice")).toBe(false);
  });

  it("treats an archived-only client list as no client", async () => {
    const business = await createBusiness();
    const client = await createClient({ businessId: business.id });
    // The status query filters archived clients out.
    const { clients } = await import("@/db/schema");
    await db.update(clients).set({ isArchived: true }).where(eq(clients.id, client.id));

    const status = await getOnboardingStatus(business.id);
    expect(stepDone(status, "client")).toBe(false);
  });
});
