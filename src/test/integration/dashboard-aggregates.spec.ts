/**
 * The exact regression this suite exists to catch: an aggregate built from a
 * correlated subquery over `payments` that quietly returns 0 for every row
 * because Drizzle rendered a column inside `sql\`…\`` unqualified (see the
 * "CORRELATED SUBQUERIES" comments in `src/lib/reports/queries.ts` and
 * `src/lib/documents/queries.ts`). A unit test cannot see this — it never
 * touches Postgres. Every assertion below is a hand-computed figure from known
 * fixtures; if the join or the subquery breaks in either direction, the
 * numbers stop matching.
 */
import { beforeEach, describe, expect, it } from "vitest";

import { countDocumentsByFilter, listDocuments } from "@/lib/documents/queries";
import { getDashboardSummary, getMonthlyRevenue, yearPeriod } from "@/lib/reports/queries";

import { signInAs } from "../support/auth";
import { createClient, createDocument, createPayment, createUser } from "../support/fixtures";

describe("dashboard and list aggregates", () => {
  let clientId: string;

  // Five documents, one currency, hand-picked totals — see the table in the
  // first `it` for what each one is supposed to contribute.
  beforeEach(async () => {
    const owner = await createUser({ role: "owner" });
    await signInAs(owner.id);

    const client = await createClient({ currency: "GBP", businessId: owner.businessId });
    clientId = client.id;

    const paidInvoice = await createDocument({
      status: "paid",
      clientId,
      totalMinor: 120_000, // £1200.00, fully paid
      issueDate: "2026-01-15",
      dueDate: "2026-01-29",
    });
    await createPayment({ documentId: paidInvoice.id, amountMinor: 120_000 });

    await createDocument({
      status: "unpaid",
      clientId,
      totalMinor: 50_000, // £500.00, unpaid, not yet due
      issueDate: "2026-02-01",
      dueDate: "2026-12-31",
    });

    const overdueInvoice = await createDocument({
      status: "overdue",
      clientId,
      totalMinor: 30_000, // £300.00, due date in the past
      issueDate: "2026-03-01",
      dueDate: "2026-03-15",
    });
    await createPayment({ documentId: overdueInvoice.id, amountMinor: 10_000 }); // partial

    await createDocument({
      status: "draft",
      clientId,
      totalMinor: 99_999, // must not appear in any total below
      issueDate: "2026-04-01",
    });

    await createDocument({
      status: "cancelled",
      clientId,
      totalMinor: 77_777, // must not appear in any total below
      issueDate: "2026-05-01",
    });

    await createDocument({
      documentType: "estimate",
      status: "sent",
      clientId,
      totalMinor: 10_000, // wrong document type for revenue — must not appear
      issueDate: "2026-06-01",
    });
  });

  it("getDashboardSummary sums invoiced/paid/outstanding/overdue correctly per currency", async () => {
    const summary = await getDashboardSummary(yearPeriod(2026));

    const gbp = summary.byCurrency.find((row) => row.currency === "GBP");
    expect(gbp, "GBP summary row must exist — this is the regression: it silently disappears").toBeDefined();

    // invoiced: paid (120000) + unpaid (50000) + overdue (30000). Draft,
    // cancelled and the estimate are excluded by type/status.
    expect(gbp!.invoiced.amount).toBe(200_000);
    // paid: 120000 (full) + 0 (unpaid) + 10000 (partial). This is the figure
    // that reads back as 0 when the correlated subquery is broken.
    expect(gbp!.paid.amount).toBe(130_000);
    // outstanding: unpaid (50000) + overdue balance (30000 - 10000 = 20000).
    // The fully paid invoice contributes nothing.
    expect(gbp!.outstanding.amount).toBe(70_000);
    // overdue: only the overdue invoice's balance (20000) — the unpaid one is
    // not yet due.
    expect(gbp!.overdue.amount).toBe(20_000);

    expect(summary.counts).toEqual({
      total: 5, // every invoice/credit_note row in the period, any status
      draft: 1,
      issued: 3, // total minus draft and cancelled
      paid: 1,
      unpaid: 1,
      overdue: 1,
    });
  });

  it("getMonthlyRevenue attributes invoiced and paid to the right calendar month", async () => {
    const rows = await getMonthlyRevenue(yearPeriod(2026), "GBP");
    const byMonth = new Map(rows.map((row) => [row.month, row]));

    expect(byMonth.get("2026-01")?.invoiced.amount).toBe(120_000);
    expect(byMonth.get("2026-01")?.paid.amount).toBe(120_000);

    expect(byMonth.get("2026-02")?.invoiced.amount).toBe(50_000);
    expect(byMonth.get("2026-02")?.paid.amount).toBe(0);

    expect(byMonth.get("2026-03")?.invoiced.amount).toBe(30_000);
    expect(byMonth.get("2026-03")?.paid.amount).toBe(10_000);

    // The draft, the cancelled document and the estimate must not surface a
    // month row of their own.
    expect(byMonth.has("2026-04")).toBe(false);
    expect(byMonth.has("2026-05")).toBe(false);
    expect(byMonth.has("2026-06")).toBe(false);
  });

  it("listDocuments rollups agree with the dashboard's own totals", async () => {
    const page = await listDocuments({ types: ["invoice"] });
    const gbp = page.rollups.find((row) => row.currency === "GBP");

    expect(gbp).toBeDefined();
    expect(gbp!.issued.amount).toBe(200_000);
    expect(gbp!.paid.amount).toBe(130_000);
    expect(gbp!.outstanding.amount).toBe(70_000);
    // Every invoice-typed row counts here regardless of status: paid, unpaid,
    // overdue, draft and cancelled — 5.
    expect(gbp!.count).toBe(5);
  });

  it("countDocumentsByFilter matches the same rows listDocuments' filters return", async () => {
    const counts = await countDocumentsByFilter(["invoice"]);
    // Note "unpaid" here is the list-view filter chip's definition — sent,
    // unpaid *and* overdue all read as "money owed" — which is deliberately
    // broader than `getDashboardSummary`'s `counts.unpaid`, which excludes
    // overdue. Both are correct; they answer different questions.
    // Every chip, including the estimate-side ones. They are counted in the
    // same pass for all types, so an invoice-scoped call still reports them —
    // as zero here, since these fixtures are invoices.
    expect(counts).toEqual({
      all: 5,
      draft: 1,
      paid: 1,
      unpaid: 2,
      overdue: 1,
      sent: 0,
      accepted: 0,
      declined: 0,
    });

    const overdueOnly = await listDocuments({ types: ["invoice"], filter: "overdue" });
    expect(overdueOnly.total).toBe(1);
    expect(overdueOnly.rows[0]?.balance.amount).toBe(20_000);
  });
});
