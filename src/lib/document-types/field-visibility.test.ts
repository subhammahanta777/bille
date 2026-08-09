import { describe, expect, it } from "vitest";

import { DOCUMENT_TYPES } from "@/lib/documents/types";

import {
  DOCUMENT_FIELD_VISIBILITY,
  MONETARY_LINE_COLUMNS,
  fieldVisibilityFor,
  showsLineColumn,
} from "./field-visibility";

describe("field visibility", () => {
  it("has a record for every document type §4.4 names", () => {
    for (const type of DOCUMENT_TYPES) {
      expect(DOCUMENT_FIELD_VISIBILITY[type]).toBeDefined();
      expect(fieldVisibilityFor(type).lineColumns.length).toBeGreaterThan(0);
    }
  });

  it("withholds every priced column from a delivery note", () => {
    const visibility = fieldVisibilityFor("delivery_note");
    expect(visibility.showMoney).toBe(false);
    expect(visibility.showTotals).toBe(false);
    for (const column of MONETARY_LINE_COLUMNS) {
      expect(showsLineColumn("delivery_note", column)).toBe(false);
    }
    // Description, quantity and unit are what a goods-received signature is
    // checked against — those still print.
    expect(showsLineColumn("delivery_note", "description")).toBe(true);
    expect(showsLineColumn("delivery_note", "quantity")).toBe(true);
  });

  it("shows every priced column on the types that carry money", () => {
    for (const type of ["invoice", "estimate", "pro_forma", "purchase_order", "credit_note"] as const) {
      const visibility = fieldVisibilityFor(type);
      expect(visibility.showMoney).toBe(true);
      for (const column of MONETARY_LINE_COLUMNS) {
        expect(showsLineColumn(type, column)).toBe(true);
      }
    }
  });

  it("is the only type with negative-sign amounts", () => {
    for (const type of DOCUMENT_TYPES) {
      expect(fieldVisibilityFor(type).amountSign).toBe(type === "credit_note" ? "negative" : "positive");
    }
  });
});
