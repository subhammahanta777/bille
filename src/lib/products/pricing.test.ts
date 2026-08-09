import { describe, expect, it } from "vitest";

import { money, toMajorString } from "@/lib/money/money";

import {
  currencySymbol,
  formatPriceForInput,
  formatRatePercent,
  normaliseNumericInput,
  parsePriceMajor,
  parseRatePercent,
} from "./pricing";

/**
 * The major → minor unit boundary.
 *
 * This is the one conversion in the catalogue where an off-by-a-factor-of-ten
 * mistake would be invisible in the UI and wrong on every invoice raised from
 * the entry afterwards, so it is tested from both directions and at the edges
 * of every currency class the money engine recognises: zero-decimal (JPY),
 * two-decimal (GBP) and three-decimal (KWD).
 */

/** Unwraps a successful parse, failing loudly with the message otherwise. */
function priceOf(input: string, currency: string): number {
  const result = parsePriceMajor(input, currency);
  if (!result.ok) throw new Error(`expected "${input}" to parse: ${result.error}`);
  expect(result.value.currency).toBe(currency);
  return result.value.amount;
}

function errorOf(input: string, currency: string): string {
  const result = parsePriceMajor(input, currency);
  if (result.ok) {
    throw new Error(`expected "${input}" to be rejected, got ${result.value.amount}`);
  }
  return result.error;
}

describe("parsePriceMajor — two-decimal currency", () => {
  it("converts whole and fractional major units to minor units", () => {
    expect(priceOf("12.34", "GBP")).toBe(1234);
    expect(priceOf("120", "GBP")).toBe(12000);
    expect(priceOf("0.01", "GBP")).toBe(1);
    expect(priceOf("0.1", "GBP")).toBe(10);
    expect(priceOf("0", "GBP")).toBe(0);
  });

  it("does not lose the trailing zero of a one-decimal price", () => {
    // "12.5" is £12.50, not £12.05 — the classic scaling slip.
    expect(priceOf("12.5", "GBP")).toBe(1250);
  });

  it("treats a blank price as zero, so a price-on-application service is storable", () => {
    expect(priceOf("", "GBP")).toBe(0);
    expect(priceOf("   ", "GBP")).toBe(0);
  });

  it("accepts the loose spellings a paste produces", () => {
    expect(priceOf("£1 234.56", "GBP")).toBe(123456);
    expect(priceOf("1’234.56", "GBP")).toBe(123456);
    expect(priceOf(" 42.00 ", "GBP")).toBe(4200);
    expect(priceOf(".5", "GBP")).toBe(50);
    expect(priceOf("12.", "GBP")).toBe(1200);
    expect(priceOf("007.50", "GBP")).toBe(750);
  });

  it("rejects more precision than the currency has, rather than rounding it away", () => {
    expect(errorOf("12.345", "GBP")).toContain("GBP");
    expect(errorOf("12.345", "GBP")).toContain("2 decimal places");
    // Boundary: exactly the currency's precision is fine.
    expect(priceOf("12.34", "GBP")).toBe(1234);
  });
});

describe("parsePriceMajor — zero-decimal currency", () => {
  it("treats the major unit as the minor unit for JPY", () => {
    expect(priceOf("1200", "JPY")).toBe(1200);
    expect(priceOf("0", "JPY")).toBe(0);
  });

  it("rejects any decimal place at all", () => {
    expect(errorOf("1200.5", "JPY")).toContain("no decimal places");
    expect(errorOf("1200.00", "JPY")).toContain("no decimal places");
  });
});

describe("parsePriceMajor — three-decimal currency", () => {
  it("scales KWD by 1000", () => {
    expect(priceOf("1.234", "KWD")).toBe(1234);
    expect(priceOf("1", "KWD")).toBe(1000);
    expect(priceOf("0.001", "KWD")).toBe(1);
  });

  it("rejects a fourth decimal place", () => {
    expect(errorOf("1.2345", "KWD")).toContain("3 decimal places");
  });
});

describe("parsePriceMajor — refusals", () => {
  it("refuses to guess what a comma means", () => {
    // "1,5" is 1.50 in Berlin and 15 in London. Guessing is a 10x error.
    expect(errorOf("1,5", "GBP")).toContain("full stop");
    expect(errorOf("1,234.56", "GBP")).toContain("full stop");
  });

  it("refuses a negative catalogue price", () => {
    expect(errorOf("-5.00", "GBP")).toContain("negative");
  });

  it("refuses text, exponents and multiple decimal points", () => {
    expect(errorOf("abc", "GBP")).toContain("digits");
    expect(errorOf("1e3", "GBP")).toContain("digits");
    expect(errorOf("1.2.3", "GBP")).toContain("digits");
    expect(errorOf(".", "GBP")).toContain("digits");
  });

  it("refuses an amount past the safe-integer ceiling instead of silently truncating", () => {
    expect(errorOf("999999999999999999999", "GBP")).toContain("larger than");
  });

  it("refuses a price with no valid currency to be denominated in", () => {
    expect(errorOf("10.00", "")).toContain("currency");
    expect(errorOf("10.00", "gbp!")).toContain("currency");
  });
});

describe("formatPriceForInput", () => {
  it("renders minor units at the currency's full precision", () => {
    expect(formatPriceForInput(1234, "GBP")).toBe("12.34");
    expect(formatPriceForInput(1200, "GBP")).toBe("12.00");
    expect(formatPriceForInput(0, "GBP")).toBe("0.00");
    expect(formatPriceForInput(1200, "JPY")).toBe("1200");
    expect(formatPriceForInput(1234, "KWD")).toBe("1.234");
  });

  it("round-trips through parsePriceMajor unchanged", () => {
    const cases: [number, string][] = [
      [0, "GBP"],
      [1, "GBP"],
      [1234, "GBP"],
      [99999999, "GBP"],
      [1200, "JPY"],
      [1234, "KWD"],
      [1, "KWD"],
    ];

    for (const [minorUnits, currency] of cases) {
      const rendered = formatPriceForInput(minorUnits, currency);
      expect(priceOf(rendered, currency)).toBe(minorUnits);
    }
  });

  it("agrees with the money engine's own major-unit rendering", () => {
    expect(formatPriceForInput(1234, "GBP")).toBe(toMajorString(money(1234, "GBP")));
  });
});

describe("parseRatePercent", () => {
  it("canonicalises equivalent spellings of the same rate", () => {
    const canonical = (input: string) => {
      const result = parseRatePercent(input);
      if (!result.ok) throw new Error(result.error);
      return result.value;
    };

    expect(canonical("20")).toBe("20");
    expect(canonical("20.0")).toBe("20");
    expect(canonical("20.0000")).toBe("20");
    expect(canonical("5.5")).toBe("5.5");
    expect(canonical("0")).toBe("0");
    expect(canonical("")).toBe("0");
    expect(canonical("100")).toBe("100");
  });

  it("rejects rates outside 0–100 and beyond four decimal places", () => {
    const failure = (input: string) => {
      const result = parseRatePercent(input);
      if (result.ok) throw new Error(`expected "${input}" to be rejected`);
      return result.error;
    };

    expect(failure("100.01")).toContain("more than 100%");
    expect(failure("-1")).toContain("negative");
    expect(failure("1.23456")).toContain("4 decimal places");
    expect(failure("twenty")).toContain("percentage");
    expect(failure("5,5")).toContain("full stop");
  });
});

describe("formatRatePercent", () => {
  it("shortens what Postgres returns for a numeric(9, 4) column", () => {
    expect(formatRatePercent("20.0000")).toBe("20");
    expect(formatRatePercent("5.5000")).toBe("5.5");
    expect(formatRatePercent("0.0000")).toBe("0");
  });

  it("survives null, empty and unparseable input", () => {
    expect(formatRatePercent(null)).toBe("0");
    expect(formatRatePercent(undefined)).toBe("0");
    expect(formatRatePercent("")).toBe("0");
    expect(formatRatePercent("not a number")).toBe("not a number");
  });
});

describe("currencySymbol", () => {
  it("returns a short symbol for a known currency", () => {
    const symbol = currencySymbol("GBP");
    expect(symbol.length).toBeGreaterThan(0);
    expect(symbol.length).toBeLessThanOrEqual(4);
  });

  it("falls back to the code, and to empty for a non-code", () => {
    // "ZZZ" is not an assigned code; Intl either throws or echoes it back, and
    // either way the adornment must not be blank for a valid-shaped code.
    expect(currencySymbol("ZZZ").length).toBeGreaterThan(0);
    expect(currencySymbol("")).toBe("");
    expect(currencySymbol("pounds")).toBe("");
  });
});

describe("normaliseNumericInput", () => {
  it("strips grouping marks and currency symbols but keeps the comma visible", () => {
    expect(normaliseNumericInput(" £1 234.56 ")).toBe("1234.56");
    // The comma survives normalisation so the parser can name it in the error.
    expect(normaliseNumericInput("1,234.56")).toBe("1,234.56");
  });
});
