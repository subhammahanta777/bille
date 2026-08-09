import { describe, expect, it } from "vitest";

import { toMajorString } from "@/lib/money/money";
import { calculateDocumentTotals } from "@/lib/money/totals";

import { expenseAmountsFromRow, normalizeTaxRate, resolveExpenseAmounts } from "./amounts";

describe("resolveExpenseAmounts — tax as a rate", () => {
  it("derives tax from the net amount", () => {
    const amounts = resolveExpenseAmounts({
      currency: "GBP",
      amountMajor: "128.40",
      tax: { mode: "rate", percent: "20" },
    });

    expect(toMajorString(amounts.net)).toBe("128.40");
    expect(toMajorString(amounts.tax)).toBe("25.68");
    expect(toMajorString(amounts.gross)).toBe("154.08");
    expect(amounts.taxRatePercent).toBe("20");
  });

  it("rounds exactly as an invoice line at the same rate would", () => {
    // The guarantee that matters: an expense and an invoice line must never
    // disagree by a penny, so the expense path goes through the same engine.
    const amountMajor = "0.125";
    const viaDocument = calculateDocumentTotals({
      currency: "GBP",
      lines: [{ quantity: "1", unitPrice: amountMajor, taxRatePercent: "17.5" }],
    });
    const amounts = resolveExpenseAmounts({
      currency: "GBP",
      amountMajor,
      tax: { mode: "rate", percent: "17.5" },
    });

    expect(amounts.net).toEqual(viaDocument.netTotal);
    expect(amounts.tax).toEqual(viaDocument.taxTotal);
    expect(amounts.gross).toEqual(viaDocument.total);
  });

  it("rounds half away from zero at the half penny", () => {
    const amounts = resolveExpenseAmounts({
      currency: "GBP",
      amountMajor: "0.10",
      tax: { mode: "rate", percent: "5" },
    });
    // 0.5p rounds up to 1p, not down and not to even.
    expect(toMajorString(amounts.tax)).toBe("0.01");
  });

  it("handles a zero rate and a zero amount", () => {
    const zeroRate = resolveExpenseAmounts({
      currency: "GBP",
      amountMajor: "94.60",
      tax: { mode: "rate", percent: "0" },
    });
    expect(toMajorString(zeroRate.tax)).toBe("0.00");
    expect(toMajorString(zeroRate.gross)).toBe("94.60");

    const zeroAmount = resolveExpenseAmounts({
      currency: "GBP",
      amountMajor: "0",
      tax: { mode: "rate", percent: "20" },
    });
    expect(toMajorString(zeroAmount.gross)).toBe("0.00");
  });

  it("respects a zero-decimal currency", () => {
    const amounts = resolveExpenseAmounts({
      currency: "JPY",
      amountMajor: "12000",
      tax: { mode: "rate", percent: "10" },
    });

    expect(amounts.net).toEqual({ amount: 12000, currency: "JPY" });
    expect(toMajorString(amounts.tax)).toBe("1200");
  });

  it("respects a three-decimal currency", () => {
    const amounts = resolveExpenseAmounts({
      currency: "KWD",
      amountMajor: "10.500",
      tax: { mode: "rate", percent: "5" },
    });

    expect(amounts.net).toEqual({ amount: 10500, currency: "KWD" });
    expect(toMajorString(amounts.tax)).toBe("0.525");
  });

  it("refuses a negative rate rather than inventing a credit", () => {
    expect(() =>
      resolveExpenseAmounts({
        currency: "GBP",
        amountMajor: "10.00",
        tax: { mode: "rate", percent: "-5" },
      }),
    ).toThrow();
  });
});

describe("resolveExpenseAmounts — tax as an amount", () => {
  it("takes the figure off the receipt and records no rate", () => {
    const amounts = resolveExpenseAmounts({
      currency: "GBP",
      amountMajor: "43.29",
      tax: { mode: "amount", amountMajor: "8.65" },
    });

    expect(toMajorString(amounts.net)).toBe("43.29");
    expect(toMajorString(amounts.tax)).toBe("8.65");
    expect(toMajorString(amounts.gross)).toBe("51.94");
    // Null, not a back-computed 19.98%: the receipt never claimed a rate.
    expect(amounts.taxRatePercent).toBeNull();
  });

  it("accepts no tax at all", () => {
    const amounts = resolveExpenseAmounts({
      currency: "EUR",
      amountMajor: "20.00",
      tax: { mode: "amount", amountMajor: "0" },
    });

    expect(toMajorString(amounts.gross)).toBe("20.00");
    expect(amounts.tax).toEqual({ amount: 0, currency: "EUR" });
  });
});

describe("normalizeTaxRate", () => {
  it("collapses equivalent spellings to one stored form", () => {
    expect(normalizeTaxRate("20")).toBe("20");
    expect(normalizeTaxRate("20.00")).toBe("20");
    expect(normalizeTaxRate("17.50")).toBe("17.5");
    expect(normalizeTaxRate("5.12345")).toBe("5.1235");
  });
});

describe("expenseAmountsFromRow", () => {
  it("rehydrates stored minor units into Money", () => {
    const amounts = expenseAmountsFromRow({ amount: 12840, taxAmount: 2568, currency: "GBP" });

    expect(toMajorString(amounts.net)).toBe("128.40");
    expect(toMajorString(amounts.gross)).toBe("154.08");
  });

  it("refuses to mix currencies, because the money engine does", () => {
    expect(() =>
      expenseAmountsFromRow({ amount: 1, taxAmount: 1, currency: "not a currency" }),
    ).toThrow();
  });
});
