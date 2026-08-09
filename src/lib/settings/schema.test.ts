import { describe, expect, it } from "vitest";

import {
  businessDetailsSchema,
  formatTaxRateLines,
  numberingSchemeSchema,
  parseTaxRateLines,
  taxSettingsSchema,
  themeSchema,
} from "./schema";

describe("businessDetailsSchema", () => {
  it("requires a trading name and accepts empty optional fields", () => {
    expect(businessDetailsSchema.safeParse({ businessName: "" }).success).toBe(false);
    expect(businessDetailsSchema.safeParse({ businessName: "Rowe Studio" }).success).toBe(true);
  });

  it("accepts a blank contact email but refuses a malformed one", () => {
    expect(
      businessDetailsSchema.safeParse({ businessName: "Rowe Studio", contactEmail: "" }).success,
    ).toBe(true);
    expect(
      businessDetailsSchema.safeParse({ businessName: "Rowe Studio", contactEmail: "nope" })
        .success,
    ).toBe(false);
  });
});

describe("taxSettingsSchema", () => {
  it("accepts whole and fractional rates", () => {
    const base = { fiscalYearStartMonth: "4", fiscalYearStartDay: "6" };
    expect(taxSettingsSchema.safeParse({ ...base, defaultTaxRatePercent: "20" }).success).toBe(true);
    expect(taxSettingsSchema.safeParse({ ...base, defaultTaxRatePercent: "5.5" }).success).toBe(
      true,
    );
    expect(taxSettingsSchema.safeParse({ ...base, defaultTaxRatePercent: "20%" }).success).toBe(
      false,
    );
  });

  it("refuses a fiscal year start outside the calendar", () => {
    expect(
      taxSettingsSchema.safeParse({
        defaultTaxRatePercent: "20",
        fiscalYearStartMonth: "13",
        fiscalYearStartDay: "6",
      }).success,
    ).toBe(false);
  });
});

describe("tax rate lines", () => {
  it("round-trips label:percent pairs", () => {
    const parsed = parseTaxRateLines("Standard:20\nReduced:5\n");
    expect(parsed).toEqual([
      { label: "Standard", percent: "20" },
      { label: "Reduced", percent: "5" },
    ]);
    expect(formatTaxRateLines(parsed)).toBe("Standard:20\nReduced:5");
  });

  it("drops lines that are not a usable pair", () => {
    expect(parseTaxRateLines("Standard\n:20\nZero:0")).toEqual([{ label: "Zero", percent: "0" }]);
  });

  it("formats an absent list as an empty string", () => {
    expect(formatTaxRateLines(null)).toBe("");
  });
});

describe("numberingSchemeSchema", () => {
  it("requires the sequence token, or the numbers would all be identical", () => {
    const base = { prefix: "INV", padding: "3", reset: "yearly" };
    expect(numberingSchemeSchema.safeParse({ ...base, format: "{prefix}-{yy}-{seq}" }).success).toBe(
      true,
    );
    expect(numberingSchemeSchema.safeParse({ ...base, format: "{prefix}-{yy}" }).success).toBe(
      false,
    );
  });

  it("coerces the padding from the form's string value", () => {
    const parsed = numberingSchemeSchema.safeParse({
      prefix: "INV",
      padding: "4",
      reset: "monthly",
      format: "{prefix}-{seq}",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.padding).toBe(4);
  });
});

describe("themeSchema", () => {
  const theme = {
    name: "House style",
    primaryColor: "#0066cc",
    secondaryColor: "#f5f5f7",
    textColor: "#1d1d1f",
    mutedTextColor: "#7a7a7a",
    backgroundColor: "#ffffff",
    borderColor: "#e0e0e0",
    tableHeaderBackgroundColor: "#f5f5f7",
    tableHeaderTextColor: "#1d1d1f",
    totalsHighlightColor: "#f5f5f7",
    headingFontFamily: "SF Pro Display",
    bodyFontFamily: "SF Pro Text",
    baseFontSizePt: "10",
    headingFontSizePt: "22",
    layoutTemplateKey: "classic",
  };

  it("accepts a complete theme", () => {
    expect(themeSchema.safeParse(theme).success).toBe(true);
  });

  it("refuses a colour that is not six-digit hex", () => {
    expect(themeSchema.safeParse({ ...theme, primaryColor: "blue" }).success).toBe(false);
    expect(themeSchema.safeParse({ ...theme, primaryColor: "#06c" }).success).toBe(false);
  });

  it("refuses an unknown layout template", () => {
    expect(themeSchema.safeParse({ ...theme, layoutTemplateKey: "fancy" }).success).toBe(false);
  });
});
