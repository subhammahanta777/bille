import { describe, expect, it } from "vitest";

import type { ParsedDocumentRow } from "./parse";
import { deriveDocumentTotals, deriveStatusPlan } from "./derive";

function row(overrides: Partial<ParsedDocumentRow> = {}): ParsedDocumentRow {
  return {
    number: "INV-0001",
    documentType: "invoice",
    issueDate: "2026-01-01",
    currency: "GBP",
    status: "unpaid",
    statusGiven: false,
    description: "INV-0001",
    figures: { total: "120.00" },
    paymentMethod: "bank_transfer",
    ...overrides,
  };
}

describe("deriveDocumentTotals", () => {
  it("reproduces an exact net + tax split without a mismatch", () => {
    const { totals, totalMismatch, simplified } = deriveDocumentTotals(
      row({ figures: { total: "1200.00", netTotal: "1000.00", taxTotal: "200.00" } }),
    );
    expect(totals.total.amount).toBe(120_000);
    expect(totals.netTotal.amount).toBe(100_000);
    expect(totals.taxTotal.amount).toBe(20_000);
    expect(totalMismatch).toBeNull();
    expect(simplified).toBe(false);
  });

  it("backs the net out of a stated tax rate when no net or tax figure is given", () => {
    const { totals, totalMismatch } = deriveDocumentTotals(
      row({ figures: { total: "120.00", taxRatePercent: "20" } }),
    );
    expect(totals.total.amount).toBe(12_000);
    expect(totals.netTotal.amount).toBe(10_000);
    expect(totals.taxTotal.amount).toBe(2_000);
    expect(totalMismatch).toBeNull();
  });

  it("treats a bare total as fully net when nothing else is given", () => {
    const { totals } = deriveDocumentTotals(row({ figures: { total: "50.00" } }));
    expect(totals.total.amount).toBe(5_000);
    expect(totals.taxTotal.amount).toBe(0);
  });

  it("falls back to the stated total, simplified, when the figures do not make a valid line", () => {
    // discountTotal (-50) bigger in magnitude than the reconstructed gross
    // produces a negative discount percent, which the money engine rejects.
    const { totals, simplified, totalMismatch } = deriveDocumentTotals(
      row({ figures: { total: "100.00", netTotal: "100.00", discountTotal: "-50.00" } }),
    );
    expect(simplified).toBe(true);
    expect(totals.total.amount).toBe(10_000);
    expect(totalMismatch).toBeNull();
  });

  it("flags a mismatch when the reconstructed total does not land on the file's figure", () => {
    // net + tax given directly do not add up to the stated gross total.
    const { totalMismatch } = deriveDocumentTotals(
      row({ figures: { total: "999.00", netTotal: "100.00", taxTotal: "20.00" } }),
    );
    expect(totalMismatch).toEqual({ fileTotal: "999.00", computedTotal: "120.00" });
  });
});

describe("deriveStatusPlan", () => {
  it("a stated 'paid' status with no amount records the whole total as paid", () => {
    const { totals } = deriveDocumentTotals(row({ figures: { total: "120.00" } }));
    const plan = deriveStatusPlan(row({ status: "paid", statusGiven: true }), totals);
    expect(plan.status).toBe("paid");
    expect(plan.paymentAmount).toBe("120");
  });

  it("an unpaid invoice past its due date lands as overdue", () => {
    const { totals } = deriveDocumentTotals(row({ figures: { total: "120.00" } }));
    const plan = deriveStatusPlan(row({ dueDate: "2020-01-01" }), totals);
    expect(plan.status).toBe("overdue");
    expect(plan.paymentAmount).toBeNull();
  });

  it("a partial payment short of the total leaves the document unpaid, not paid", () => {
    const { totals } = deriveDocumentTotals(row({ figures: { total: "120.00" } }));
    const plan = deriveStatusPlan(row({ figures: { total: "120.00", amountPaid: "60.00" } }), totals);
    expect(plan.status).toBe("unpaid");
    expect(plan.paymentAmount).toBe("60");
  });

  it("a non-billable type keeps its stated status and never records a payment", () => {
    const { totals } = deriveDocumentTotals(row({ documentType: "estimate", figures: { total: "500.00" } }));
    const plan = deriveStatusPlan(
      row({ documentType: "estimate", status: "accepted", statusGiven: true }),
      totals,
    );
    expect(plan.status).toBe("accepted");
    expect(plan.paymentAmount).toBeNull();
  });

  it("a cancelled status short-circuits status derivation for any type", () => {
    const { totals } = deriveDocumentTotals(row({ figures: { total: "120.00" } }));
    const plan = deriveStatusPlan(row({ status: "cancelled", statusGiven: true }), totals);
    expect(plan.status).toBe("cancelled");
    expect(plan.paymentAmount).toBeNull();
  });
});
