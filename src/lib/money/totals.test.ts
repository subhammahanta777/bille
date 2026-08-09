import { describe, expect, it } from "vitest";

import { MoneyError, sum, toMajorString } from "./money";
import { calculateDocumentTotals, type LineItemInput } from "./totals";

const line = (overrides: Partial<LineItemInput> = {}): LineItemInput => ({
  quantity: 1,
  unitPrice: "100.00",
  taxRatePercent: 0,
  ...overrides,
});

describe("line maths", () => {
  it("computes a plain line", () => {
    const totals = calculateDocumentTotals({
      currency: "GBP",
      lines: [line({ quantity: 3, unitPrice: "25.00" })],
    });

    expect(toMajorString(totals.subtotal)).toBe("75.00");
    expect(toMajorString(totals.netTotal)).toBe("75.00");
    expect(toMajorString(totals.taxTotal)).toBe("0.00");
    expect(toMajorString(totals.total)).toBe("75.00");
  });

  it("applies a per-line discount before tax", () => {
    const totals = calculateDocumentTotals({
      currency: "GBP",
      lines: [line({ quantity: 2, unitPrice: "50.00", discountPercent: 10, taxRatePercent: 20 })],
    });

    expect(toMajorString(totals.subtotal)).toBe("100.00");
    expect(toMajorString(totals.discountTotal)).toBe("10.00");
    expect(toMajorString(totals.netTotal)).toBe("90.00");
    expect(toMajorString(totals.taxTotal)).toBe("18.00");
    expect(toMajorString(totals.total)).toBe("108.00");
  });

  it("keeps sub-cent unit prices exact until the line is rounded", () => {
    // 1000 × 0.0125 = 12.50 exactly; a naive cents-only model would lose this.
    const totals = calculateDocumentTotals({
      currency: "GBP",
      lines: [line({ quantity: 1000, unitPrice: "0.0125" })],
    });

    expect(toMajorString(totals.netTotal)).toBe("12.50");
  });

  it("supports fractional quantities", () => {
    const totals = calculateDocumentTotals({
      currency: "GBP",
      lines: [line({ quantity: "7.5", unitPrice: "80.00", taxRatePercent: 20 })],
    });

    expect(toMajorString(totals.netTotal)).toBe("600.00");
    expect(toMajorString(totals.total)).toBe("720.00");
  });
});

describe("tax breakdown", () => {
  it("groups lines by rate and sorts ascending", () => {
    const totals = calculateDocumentTotals({
      currency: "GBP",
      lines: [
        line({ unitPrice: "100.00", taxRatePercent: 20 }),
        line({ unitPrice: "50.00", taxRatePercent: 5 }),
        line({ unitPrice: "200.00", taxRatePercent: 20 }),
        line({ unitPrice: "10.00", taxRatePercent: 0 }),
      ],
    });

    expect(totals.taxBreakdown.map((row) => row.ratePercent)).toEqual(["0", "5", "20"]);
    expect(toMajorString(totals.taxBreakdown[0].tax)).toBe("0.00");
    expect(toMajorString(totals.taxBreakdown[1].tax)).toBe("2.50");
    // 20% group nets 300.00
    expect(toMajorString(totals.taxBreakdown[2].net)).toBe("300.00");
    expect(toMajorString(totals.taxBreakdown[2].tax)).toBe("60.00");
    expect(toMajorString(totals.taxTotal)).toBe("62.50");
    expect(toMajorString(totals.total)).toBe("422.50");
  });

  it("treats equivalent rate spellings as one group", () => {
    const totals = calculateDocumentTotals({
      currency: "GBP",
      lines: [
        line({ unitPrice: "100.00", taxRatePercent: 20 }),
        line({ unitPrice: "100.00", taxRatePercent: "20.0" }),
        line({ unitPrice: "100.00", taxRatePercent: "20.00" }),
      ],
    });

    expect(totals.taxBreakdown).toHaveLength(1);
    expect(toMajorString(totals.taxBreakdown[0].tax)).toBe("60.00");
  });

  it("taxes the rate group once rather than accumulating per-line rounding", () => {
    // Three lines of 3.33 → group net 9.99 → 20% = 1.998 → 2.00.
    // Rounding each line individually would give 0.67 × 3 = 2.01.
    const totals = calculateDocumentTotals({
      currency: "GBP",
      lines: [
        line({ unitPrice: "3.33", taxRatePercent: 20 }),
        line({ unitPrice: "3.33", taxRatePercent: 20 }),
        line({ unitPrice: "3.33", taxRatePercent: 20 }),
      ],
    });

    expect(toMajorString(totals.netTotal)).toBe("9.99");
    expect(toMajorString(totals.taxTotal)).toBe("2.00");
    expect(toMajorString(totals.total)).toBe("11.99");
  });
});

describe("invariants", () => {
  const messy = calculateDocumentTotals({
    currency: "GBP",
    lines: [
      line({ quantity: 3, unitPrice: "3.33", discountPercent: 7, taxRatePercent: 20 }),
      line({ quantity: 7, unitPrice: "1.11", taxRatePercent: 5 }),
      line({ quantity: "2.5", unitPrice: "19.99", discountPercent: "12.5", taxRatePercent: 20 }),
      line({ quantity: 1, unitPrice: "0.01", taxRatePercent: 0 }),
    ],
  });

  it("line nets sum exactly to netTotal", () => {
    const lineNets = sum(
      messy.lines.map((l) => l.net),
      "GBP",
    );
    expect(lineNets.amount).toBe(messy.netTotal.amount);
  });

  it("breakdown nets sum exactly to netTotal", () => {
    const breakdownNets = sum(
      messy.taxBreakdown.map((row) => row.net),
      "GBP",
    );
    expect(breakdownNets.amount).toBe(messy.netTotal.amount);
  });

  it("apportioned line tax sums exactly to taxTotal", () => {
    const lineTaxes = sum(
      messy.lines.map((l) => l.tax),
      "GBP",
    );
    expect(lineTaxes.amount).toBe(messy.taxTotal.amount);
  });

  it("subtotal minus discount equals netTotal", () => {
    expect(messy.subtotal.amount - messy.discountTotal.amount).toBe(messy.netTotal.amount);
  });

  it("netTotal plus taxTotal equals total", () => {
    expect(messy.netTotal.amount + messy.taxTotal.amount).toBe(messy.total.amount);
  });
});

describe("currencies without two decimals", () => {
  it("handles a zero-decimal currency", () => {
    const totals = calculateDocumentTotals({
      currency: "JPY",
      lines: [line({ quantity: 3, unitPrice: "1000", taxRatePercent: 10 })],
    });

    expect(toMajorString(totals.netTotal)).toBe("3000");
    expect(toMajorString(totals.taxTotal)).toBe("300");
    expect(toMajorString(totals.total)).toBe("3300");
  });

  it("handles a three-decimal currency", () => {
    const totals = calculateDocumentTotals({
      currency: "KWD",
      lines: [line({ quantity: 2, unitPrice: "1.2345", taxRatePercent: 5 })],
    });

    expect(toMajorString(totals.netTotal)).toBe("2.469");
    expect(toMajorString(totals.taxTotal)).toBe("0.123");
    expect(toMajorString(totals.total)).toBe("2.592");
  });
});

describe("deposits", () => {
  it("computes a percentage deposit against the total", () => {
    const totals = calculateDocumentTotals({
      currency: "GBP",
      lines: [line({ unitPrice: "1000.00", taxRatePercent: 20 })],
      deposit: { percent: 25 },
    });

    expect(toMajorString(totals.total)).toBe("1200.00");
    expect(toMajorString(totals.deposit!)).toBe("300.00");
    expect(toMajorString(totals.balanceAfterDeposit)).toBe("900.00");
  });

  it("accepts a fixed deposit amount", () => {
    const totals = calculateDocumentTotals({
      currency: "GBP",
      lines: [line({ unitPrice: "1000.00" })],
      deposit: { amount: "150.00" },
    });

    expect(toMajorString(totals.deposit!)).toBe("150.00");
    expect(toMajorString(totals.balanceAfterDeposit)).toBe("850.00");
  });

  it("reports no deposit when none was requested", () => {
    const totals = calculateDocumentTotals({
      currency: "GBP",
      lines: [line()],
    });

    expect(totals.deposit).toBeNull();
    expect(totals.balanceAfterDeposit.amount).toBe(totals.total.amount);
  });
});

describe("credit notes", () => {
  it("carries negative quantities through to a negative total", () => {
    const totals = calculateDocumentTotals({
      currency: "GBP",
      lines: [line({ quantity: -2, unitPrice: "50.00", taxRatePercent: 20 })],
    });

    expect(toMajorString(totals.netTotal)).toBe("-100.00");
    expect(toMajorString(totals.taxTotal)).toBe("-20.00");
    expect(toMajorString(totals.total)).toBe("-120.00");
  });
});

describe("validation", () => {
  it("rejects an out-of-range discount", () => {
    expect(() =>
      calculateDocumentTotals({
        currency: "GBP",
        lines: [line({ discountPercent: 120 })],
      }),
    ).toThrow(MoneyError);

    expect(() =>
      calculateDocumentTotals({
        currency: "GBP",
        lines: [line({ discountPercent: -1 })],
      }),
    ).toThrow(MoneyError);
  });

  it("rejects a negative tax rate", () => {
    expect(() =>
      calculateDocumentTotals({
        currency: "GBP",
        lines: [line({ taxRatePercent: -5 })],
      }),
    ).toThrow(MoneyError);
  });

  it("rejects a deposit percent outside 0-100", () => {
    expect(() =>
      calculateDocumentTotals({
        currency: "GBP",
        lines: [line()],
        deposit: { percent: 101 },
      }),
    ).toThrow(MoneyError);
  });

  it("handles an empty document", () => {
    const totals = calculateDocumentTotals({ currency: "GBP", lines: [] });
    expect(toMajorString(totals.total)).toBe("0.00");
    expect(totals.taxBreakdown).toEqual([]);
  });
});
