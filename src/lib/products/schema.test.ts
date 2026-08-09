import { describe, expect, it } from "vitest";

import {
  COMMON_CURRENCIES,
  emptyProductFormValues,
  mergeCurrencyOptions,
  parsePageParam,
  parseStatusFilter,
  productInputSchema,
  readProductFormValues,
  type ProductFormValues,
} from "./schema";
import { buildLineDescription, escapeLikePattern, isUuid, normaliseSearchTerm } from "./text";

function values(overrides: Partial<ProductFormValues> = {}): ProductFormValues {
  return emptyProductFormValues({
    name: "Consulting",
    defaultUnit: "hour",
    currency: "GBP",
    defaultUnitPrice: "120.00",
    defaultTaxRatePercent: "20",
    ...overrides,
  });
}

function parse(overrides: Partial<ProductFormValues> = {}) {
  const result = productInputSchema.safeParse(values(overrides));
  if (!result.success) {
    throw new Error(result.error.issues.map((issue) => issue.message).join("; "));
  }
  return result.data;
}

function fieldErrors(overrides: Partial<ProductFormValues>): Record<string, string[]> {
  const result = productInputSchema.safeParse(values(overrides));
  if (result.success) throw new Error("expected validation to fail");

  const grouped: Record<string, string[]> = {};
  for (const issue of result.error.issues) {
    const key = issue.path.join(".") || "_";
    (grouped[key] ??= []).push(issue.message);
  }
  return grouped;
}

describe("productInputSchema", () => {
  it("emits minor units alongside the untouched text fields", () => {
    const parsed = parse();

    expect(parsed.defaultUnitPriceMinor).toBe(12000);
    expect(parsed.currency).toBe("GBP");
    expect(parsed.name).toBe("Consulting");
    expect(parsed.defaultUnit).toBe("hour");
    expect(parsed.defaultTaxRatePercent).toBe("20");
    expect(parsed.isActive).toBe(true);
  });

  it("derives the accepted price precision from the submitted currency", () => {
    // The same string is valid in one currency and not in another, which is why
    // the price is validated at the object level and not on the field.
    expect(parse({ currency: "KWD", defaultUnitPrice: "1.234" }).defaultUnitPriceMinor).toBe(1234);
    expect(fieldErrors({ currency: "GBP", defaultUnitPrice: "1.234" })).toHaveProperty(
      "defaultUnitPrice",
    );
    expect(parse({ currency: "JPY", defaultUnitPrice: "1200" }).defaultUnitPriceMinor).toBe(1200);
    expect(fieldErrors({ currency: "JPY", defaultUnitPrice: "1200.00" })).toHaveProperty(
      "defaultUnitPrice",
    );
  });

  it("upper-cases and trims the currency before using it", () => {
    expect(parse({ currency: " gbp " }).currency).toBe("GBP");
  });

  it("canonicalises the tax rate for the numeric(9, 4) column", () => {
    expect(parse({ defaultTaxRatePercent: "20.0000" }).defaultTaxRatePercent).toBe("20");
    expect(parse({ defaultTaxRatePercent: "5.5" }).defaultTaxRatePercent).toBe("5.5");
    expect(parse({ defaultTaxRatePercent: "" }).defaultTaxRatePercent).toBe("0");
  });

  it("normalises blank optional text to null rather than an empty string", () => {
    const parsed = parse({ description: "   ", sku: "" });
    expect(parsed.description).toBeNull();
    expect(parsed.sku).toBeNull();

    const filled = parse({ description: "  Strategy work  ", sku: " SKU-1 " });
    expect(filled.description).toBe("Strategy work");
    expect(filled.sku).toBe("SKU-1");
  });

  it("reports each bad field on its own path so the form can highlight it", () => {
    const errors = fieldErrors({
      name: "   ",
      defaultUnit: "",
      currency: "pounds",
      defaultUnitPrice: "-4",
      defaultTaxRatePercent: "500",
    });

    expect(errors).toHaveProperty("name");
    expect(errors).toHaveProperty("defaultUnit");
    expect(errors).toHaveProperty("currency");
    // Price and rate are only reachable once the currency parses, so they are
    // not asserted here — the currency failure short-circuits them by design.
  });

  it("rejects a negative price and an over-100% tax rate", () => {
    expect(fieldErrors({ defaultUnitPrice: "-4" })).toHaveProperty("defaultUnitPrice");
    expect(fieldErrors({ defaultTaxRatePercent: "101" })).toHaveProperty(
      "defaultTaxRatePercent",
    );
  });

  it("enforces the column length limits", () => {
    expect(fieldErrors({ name: "x".repeat(201) })).toHaveProperty("name");
    expect(fieldErrors({ sku: "x".repeat(65) })).toHaveProperty("sku");
    expect(fieldErrors({ defaultUnit: "x".repeat(33) })).toHaveProperty("defaultUnit");
  });

  it("keeps the active flag as submitted", () => {
    expect(parse({ isActive: false }).isActive).toBe(false);
  });
});

describe("readProductFormValues", () => {
  it("reads an unchecked checkbox as inactive and missing fields as empty", () => {
    const formData = new FormData();
    formData.set("name", "Design sprint");
    formData.set("defaultUnitPrice", "1500");

    const read = readProductFormValues(formData);
    expect(read.name).toBe("Design sprint");
    expect(read.defaultUnitPrice).toBe("1500");
    expect(read.description).toBe("");
    expect(read.isActive).toBe(false);
  });

  it("reads a present checkbox as active whatever its value attribute says", () => {
    const formData = new FormData();
    formData.set("isActive", "on");
    expect(readProductFormValues(formData).isActive).toBe(true);
  });
});

describe("query-parameter parsing", () => {
  it("falls back to the default status filter for anything unrecognised", () => {
    expect(parseStatusFilter("inactive")).toBe("inactive");
    expect(parseStatusFilter("all")).toBe("all");
    expect(parseStatusFilter("active")).toBe("active");
    expect(parseStatusFilter("nonsense")).toBe("active");
    expect(parseStatusFilter(undefined)).toBe("active");
    expect(parseStatusFilter(["all"])).toBe("active");
  });

  it("clamps the page parameter to a sane 1-based number", () => {
    expect(parsePageParam("3")).toBe(3);
    expect(parsePageParam("0")).toBe(1);
    expect(parsePageParam("-2")).toBe(1);
    expect(parsePageParam("abc")).toBe(1);
    expect(parsePageParam(undefined)).toBe(1);
  });
});

describe("mergeCurrencyOptions", () => {
  it("keeps the shortlist and adds whatever is actually in use, sorted and unique", () => {
    const merged = mergeCurrencyOptions("HUF", ["gbp", "RON"], null, undefined);

    expect(merged).toContain("HUF");
    expect(merged).toContain("RON");
    expect(merged).toEqual([...merged].sort());
    expect(new Set(merged).size).toBe(merged.length);
    for (const code of COMMON_CURRENCIES) expect(merged).toContain(code);
  });

  it("normalises case and drops anything that is not a three-letter code", () => {
    const merged = mergeCurrencyOptions(" huf ", "pounds", "", "£");
    expect(merged).toContain("HUF");
    expect(merged).not.toContain("pounds");
    expect(merged.every((code) => /^[A-Z]{3}$/.test(code))).toBe(true);
  });
});

describe("text helpers", () => {
  it("builds the line description the picker writes onto a document line", () => {
    expect(buildLineDescription("Consulting", "Strategy work")).toBe(
      "Consulting — Strategy work",
    );
    expect(buildLineDescription("Consulting", null)).toBe("Consulting");
    expect(buildLineDescription("Consulting", "   ")).toBe("Consulting");
    expect(buildLineDescription("  Consulting  ", undefined)).toBe("Consulting");
  });

  it("escapes ILIKE wildcards so a search for a literal % is not a match-all", () => {
    expect(escapeLikePattern("50%")).toBe("50\\%");
    expect(escapeLikePattern("a_b")).toBe("a\\_b");
    expect(escapeLikePattern("back\\slash")).toBe("back\\\\slash");
    expect(escapeLikePattern("plain")).toBe("plain");
  });

  it("recognises only well-formed uuids", () => {
    expect(isUuid("0b3f2a5c-6c2e-4f2b-9a1d-2f4c6d8e0a1b")).toBe(true);
    expect(isUuid("not-a-uuid")).toBe(false);
    expect(isUuid("")).toBe(false);
    expect(isUuid(undefined)).toBe(false);
    expect(isUuid(123)).toBe(false);
  });

  it("squeezes and caps a search term", () => {
    expect(normaliseSearchTerm("  design   sprint ", 120)).toBe("design sprint");
    expect(normaliseSearchTerm("x".repeat(200), 10)).toHaveLength(10);
    expect(normaliseSearchTerm(null, 120)).toBe("");
  });
});
