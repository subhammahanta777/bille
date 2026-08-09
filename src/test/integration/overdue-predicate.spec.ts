/**
 * §4.2: "Overdue status should be derived automatically when the due date has
 * passed and the invoice remains unpaid." Two surfaces answer "is this
 * overdue?" with two different mechanisms — the list view filters on the
 * stored `status` column (an index, per the comment in
 * `src/lib/documents/queries.ts`), the dashboard's `getOverdueDocuments`
 * computes it live from `dueDate` — and `syncOverdueStatuses` is the only
 * thing that keeps them saying the same thing. This spec pins both halves:
 * the live predicate is right by itself, and after a sync the stored column
 * agrees with it.
 */
import { beforeEach, describe, expect, it } from "vitest";

import { listDocuments, syncOverdueStatuses } from "@/lib/documents/queries";
import { getOverdueDocuments } from "@/lib/reports/queries";
import { db } from "@/db/client";
import { documents } from "@/db/schema";
import { eq } from "drizzle-orm";

import { signInAs } from "../support/auth";
import { createClient, createDocument, createUser, isoDateOffset } from "../support/fixtures";

describe("the overdue predicate agrees between the list view and the dashboard", () => {
  let clientId: string;
  let overdueUnsyncedId: string;
  let notYetDueId: string;
  let paidPastDueId: string;
  let overdueEstimateId: string;
  let staleOverdueId: string;

  beforeEach(async () => {
    const owner = await createUser({ role: "owner" });
    await signInAs(owner.id);

    const client = await createClient({ currency: "GBP", businessId: owner.businessId });
    clientId = client.id;

    // Past its due date, still carrying the plain "unpaid" status — as it
    // would be the moment the due date ticks over, before anything runs sync.
    overdueUnsyncedId = (
      await createDocument({
        status: "unpaid",
        clientId,
        totalMinor: 10_000,
        issueDate: isoDateOffset(-20),
        dueDate: isoDateOffset(-1),
      })
    ).id;

    notYetDueId = (
      await createDocument({
        status: "unpaid",
        clientId,
        totalMinor: 20_000,
        issueDate: isoDateOffset(-2),
        dueDate: isoDateOffset(30),
      })
    ).id;

    // Fully paid, but its due date is also in the past — must never read as
    // overdue anywhere, and sync must not touch it.
    paidPastDueId = (
      await createDocument({
        status: "paid",
        clientId,
        totalMinor: 30_000,
        issueDate: isoDateOffset(-20),
        dueDate: isoDateOffset(-1),
      })
    ).id;

    // An estimate past "due" — estimates do not carry the invoice notion of
    // overdue at all.
    overdueEstimateId = (
      await createDocument({
        documentType: "estimate",
        status: "sent",
        clientId,
        totalMinor: 5_000,
        issueDate: isoDateOffset(-20),
        dueDate: isoDateOffset(-1),
      })
    ).id;

    // Already flagged overdue, but its due date has since moved into the
    // future (a due-date edit after the flag was set) — sync must demote it.
    staleOverdueId = (
      await createDocument({
        status: "overdue",
        clientId,
        totalMinor: 15_000,
        issueDate: isoDateOffset(-10),
        dueDate: isoDateOffset(10),
      })
    ).id;
  });

  it("getOverdueDocuments finds a past-due invoice by date alone, before any sync has run", async () => {
    const overdue = await getOverdueDocuments(50);
    const ids = overdue.map((row) => row.id);

    expect(ids).toContain(overdueUnsyncedId);
    expect(ids).not.toContain(notYetDueId);
    expect(ids).not.toContain(paidPastDueId);
    expect(ids).not.toContain(overdueEstimateId);
  });

  it("the list view's stored-status filter does not yet agree, before sync", async () => {
    const page = await listDocuments({ types: ["invoice"], filter: "overdue" });
    const ids = page.rows.map((row) => row.id);

    // Correct as of right now: the column has not been synced, so the
    // list-view filter (which trusts the stored status) has not caught up
    // with the live predicate above yet.
    expect(ids).not.toContain(overdueUnsyncedId);
  });

  it("syncOverdueStatuses brings the stored status into agreement with the live predicate", async () => {
    await syncOverdueStatuses();

    const [row] = await db
      .select({ status: documents.status })
      .from(documents)
      .where(eq(documents.id, overdueUnsyncedId));
    expect(row?.status).toBe("overdue");

    const page = await listDocuments({ types: ["invoice"], filter: "overdue" });
    const listedIds = page.rows.map((r) => r.id);
    const dashboardIds = (await getOverdueDocuments(50)).map((r) => r.id);

    // Now both surfaces must agree.
    expect(listedIds).toContain(overdueUnsyncedId);
    expect(dashboardIds).toContain(overdueUnsyncedId);

    // And the invariants that never move: paid stays paid, not-yet-due stays
    // off both lists.
    const [paidRow] = await db
      .select({ status: documents.status })
      .from(documents)
      .where(eq(documents.id, paidPastDueId));
    expect(paidRow?.status).toBe("paid");
    expect(listedIds).not.toContain(notYetDueId);
    expect(dashboardIds).not.toContain(notYetDueId);
  });

  it("syncOverdueStatuses demotes a stale overdue flag once the due date moves into the future", async () => {
    await syncOverdueStatuses();

    const [row] = await db
      .select({ status: documents.status })
      .from(documents)
      .where(eq(documents.id, staleOverdueId));
    expect(row?.status).toBe("unpaid");

    const dashboardIds = (await getOverdueDocuments(50)).map((r) => r.id);
    expect(dashboardIds).not.toContain(staleOverdueId);
  });
});
