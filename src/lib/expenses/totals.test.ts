import { describe, expect, it } from "vitest";

import { toMajorString } from "@/lib/money/money";

import {
  ExpenseTotalsError,
  aggregateExpenseTotals,
  expenseTotalsFromRows,
  isMultiCurrency,
  parseMinorUnits,
  totalsForCurrency,
} from "./totals";

const PERIOD = { from: "2026-01-01", to: "2026-12-31" };

describe("parseMinorUnits", () => {
  it("reads the string Postgres returns for sum(bigint)", () => {
    // `sum()` over a bigint column is numeric, which postgres.js hands back as
    // a string. That is the whole reason this parser exists.
    expect(parseMinorUnits("12840")).toBe(12840);
    expect(parseMinorUnits("-500")).toBe(-500);
    expect(parseMinorUnits(" 42 ")).toBe(42);
  });

  it("reads numbers and bigints", () => {
    // `BigInt(...)` rather than a literal: the project targets ES2017.
    expect(parseMinorUnits(12840)).toBe(12840);
    expect(parseMinorUnits(BigInt(12840))).toBe(12840);
  });

  it("treats a missing value as zero, which is what an empty group means", () => {
    expect(parseMinorUnits(null)).toBe(0);
    expect(parseMinorUnits(undefined)).toBe(0);
  });

  it("refuses anything that is not an exact integer", () => {
    expect(() => parseMinorUnits("12.5")).toThrow(ExpenseTotalsError);
    expect(() => parseMinorUnits("1e5")).toThrow(ExpenseTotalsError);
    expect(() => parseMinorUnits("abc")).toThrow(ExpenseTotalsError);
    expect(() => parseMinorUnits(12.5)).toThrow(ExpenseTotalsError);
    expect(() => parseMinorUnits({})).toThrow(ExpenseTotalsError);
  });

  it("refuses values past the safe integer range rather than rounding them", () => {
    expect(() => parseMinorUnits("9007199254740993")).toThrow(ExpenseTotalsError);
    expect(() => parseMinorUnits(BigInt("9007199254740993"))).toThrow(ExpenseTotalsError);
  });
});

describe("expenseTotalsFromRows", () => {
  it("builds Money totals and derives gross from net plus tax", () => {
    const totals = expenseTotalsFromRows(
      [{ currency: "GBP", netMinorUnits: "12840", taxMinorUnits: "2568", count: "1" }],
      PERIOD,
    );

    const [gbp] = totals.byCurrency;
    expect(gbp?.currency).toBe("GBP");
    expect(toMajorString(gbp!.net)).toBe("128.40");
    expect(toMajorString(gbp!.tax)).toBe("25.68");
    expect(toMajorString(gbp!.gross)).toBe("154.08");
    expect(totals.count).toBe(1);
    expect(totals.from).toBe("2026-01-01");
    expect(totals.to).toBe("2026-12-31");
  });

  it("keeps currencies apart and orders them by spend", () => {
    const totals = expenseTotalsFromRows(
      [
        { currency: "EUR", netMinorUnits: "50000", taxMinorUnits: "0", count: "2" },
        { currency: "GBP", netMinorUnits: "9000", taxMinorUnits: "1800", count: "3" },
      ],
      PERIOD,
    );

    expect(totals.byCurrency.map((row) => row.currency)).toEqual(["EUR", "GBP"]);
    expect(totals.count).toBe(5);
    expect(isMultiCurrency(totals)).toBe(true);
  });

  it("respects a currency whose minor unit is not two decimals", () => {
    const totals = expenseTotalsFromRows(
      [{ currency: "JPY", netMinorUnits: "12000", taxMinorUnits: "1200", count: "1" }],
      PERIOD,
    );

    expect(toMajorString(totals.byCurrency[0]!.gross)).toBe("13200");
  });

  it("produces an empty, well-formed result for a period with no expenses", () => {
    const totals = expenseTotalsFromRows([], PERIOD);
    expect(totals.byCurrency).toEqual([]);
    expect(totals.count).toBe(0);
    expect(isMultiCurrency(totals)).toBe(false);
  });
});

describe("aggregateExpenseTotals", () => {
  it("matches the SQL path for the same rows", () => {
    const totals = aggregateExpenseTotals(
      [
        { currency: "GBP", amount: 12840, taxAmount: 2568 },
        { currency: "GBP", amount: 9460, taxAmount: 0 },
        { currency: "EUR", amount: 4500, taxAmount: 900 },
      ],
      PERIOD,
    );

    const gbp = totalsForCurrency(totals, "GBP");
    expect(gbp.count).toBe(2);
    expect(toMajorString(gbp.net)).toBe("223.00");
    expect(toMajorString(gbp.tax)).toBe("25.68");
    expect(toMajorString(gbp.gross)).toBe("248.68");

    const eur = totalsForCurrency(totals, "EUR");
    expect(toMajorString(eur.gross)).toBe("54.00");
    expect(totals.count).toBe(3);
  });

  it("handles a refund-shaped negative amount without losing the sign", () => {
    const totals = aggregateExpenseTotals([
      { currency: "GBP", amount: 10000, taxAmount: 2000 },
      { currency: "GBP", amount: -2500, taxAmount: -500 },
    ]);

    expect(toMajorString(totalsForCurrency(totals, "GBP").gross)).toBe("90.00");
  });

  it("defaults to an open-ended period when none is given", () => {
    const totals = aggregateExpenseTotals([]);
    expect(totals.from).toBeNull();
    expect(totals.to).toBeNull();
  });
});

describe("totalsForCurrency", () => {
  it("returns a zeroed total rather than undefined for an absent currency", () => {
    // Reporting subtracts this from revenue; an absent row must still be Money.
    const totals = expenseTotalsFromRows([], PERIOD);
    const gbp = totalsForCurrency(totals, "GBP");

    expect(gbp.count).toBe(0);
    expect(gbp.net).toEqual({ amount: 0, currency: "GBP" });
    expect(toMajorString(gbp.gross)).toBe("0.00");
  });
});
