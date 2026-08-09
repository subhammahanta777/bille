import { describe, expect, it } from "vitest";

import { CurrencyError, minorUnitExponent } from "./currency";
import {
  add,
  compare,
  equals,
  format,
  fromMajor,
  isNegative,
  money,
  MoneyError,
  multiply,
  negate,
  percentOf,
  subtract,
  sum,
  toMajorString,
  zero,
} from "./money";

describe("currency metadata", () => {
  it("defaults to two decimal places", () => {
    expect(minorUnitExponent("GBP")).toBe(2);
    expect(minorUnitExponent("USD")).toBe(2);
    expect(minorUnitExponent("EUR")).toBe(2);
  });

  it("knows zero-decimal and three-decimal currencies", () => {
    expect(minorUnitExponent("JPY")).toBe(0);
    expect(minorUnitExponent("KRW")).toBe(0);
    expect(minorUnitExponent("KWD")).toBe(3);
    expect(minorUnitExponent("BHD")).toBe(3);
  });

  it("rejects malformed codes", () => {
    expect(() => minorUnitExponent("gbp")).toThrow(CurrencyError);
    expect(() => minorUnitExponent("POUND")).toThrow(CurrencyError);
  });
});

describe("constructing money", () => {
  it("refuses fractional minor units", () => {
    expect(() => money(10.5, "GBP")).toThrow(MoneyError);
  });

  it("refuses amounts beyond the safe integer range", () => {
    expect(() => money(Number.MAX_SAFE_INTEGER + 2, "GBP")).toThrow(MoneyError);
  });

  it("converts major units, rounding half-up", () => {
    expect(fromMajor("1.005", "GBP").amount).toBe(101);
    expect(fromMajor("1.004", "GBP").amount).toBe(100);
    expect(fromMajor("2.675", "GBP").amount).toBe(268);
  });

  it("rounds half away from zero for negatives", () => {
    expect(fromMajor("-1.005", "GBP").amount).toBe(-101);
  });

  it("respects the currency's minor unit", () => {
    expect(fromMajor("1234", "JPY").amount).toBe(1234);
    expect(toMajorString(fromMajor("1234", "JPY"))).toBe("1234");

    expect(fromMajor("1.2345", "KWD").amount).toBe(1235);
    expect(toMajorString(fromMajor("1.2345", "KWD"))).toBe("1.235");
  });
});

describe("arithmetic", () => {
  it("is immune to binary floating point error", () => {
    // 0.1 + 0.2 !== 0.3 in IEEE-754. It must here.
    const result = add(fromMajor("0.1", "GBP"), fromMajor("0.2", "GBP"));
    expect(toMajorString(result)).toBe("0.30");
  });

  it("stays exact across a long running total", () => {
    const pennies = Array.from({ length: 1000 }, () => fromMajor("0.01", "GBP"));
    expect(toMajorString(sum(pennies, "GBP"))).toBe("10.00");
  });

  it("adds, subtracts and negates", () => {
    const a = fromMajor("10.00", "GBP");
    const b = fromMajor("2.50", "GBP");
    expect(toMajorString(add(a, b))).toBe("12.50");
    expect(toMajorString(subtract(a, b))).toBe("7.50");
    expect(toMajorString(negate(b))).toBe("-2.50");
    expect(isNegative(negate(b))).toBe(true);
  });

  it("refuses to mix currencies", () => {
    expect(() => add(fromMajor("1", "GBP"), fromMajor("1", "USD"))).toThrow(MoneyError);
    expect(() => subtract(fromMajor("1", "GBP"), fromMajor("1", "EUR"))).toThrow(MoneyError);
  });

  it("multiplies and takes percentages with half-up rounding", () => {
    expect(toMajorString(multiply(fromMajor("10.00", "GBP"), "0.333"))).toBe("3.33");
    expect(toMajorString(percentOf(fromMajor("100.00", "GBP"), 20))).toBe("20.00");
    // 33.33 × 20% = 6.666 → 6.67
    expect(toMajorString(percentOf(fromMajor("33.33", "GBP"), 20))).toBe("6.67");
  });

  it("sums an empty list to zero of the given currency", () => {
    expect(equals(sum([], "GBP"), zero("GBP"))).toBe(true);
  });

  it("compares", () => {
    const a = fromMajor("5.00", "GBP");
    const b = fromMajor("7.00", "GBP");
    expect(compare(a, b)).toBe(-1);
    expect(compare(b, a)).toBe(1);
    expect(compare(a, fromMajor("5.00", "GBP"))).toBe(0);
  });
});

describe("formatting", () => {
  it("formats per locale and currency", () => {
    expect(format(fromMajor("1234.5", "GBP"), "en-GB")).toBe("£1,234.50");
    // en-GB qualifies the yen symbol as JP¥; what matters is the absence of decimals.
    expect(format(fromMajor("1234", "JPY"), "en-GB")).toBe("JP¥1,234");
    expect(format(fromMajor("1234", "JPY"), "en-GB")).not.toContain(".");
  });

  it("shows the right number of decimals for three-decimal currencies", () => {
    expect(format(fromMajor("1.235", "KWD"), "en-GB")).toContain("1.235");
  });
});
