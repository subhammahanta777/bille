import { describe, expect, it } from "vitest";

import { extractSequenceValue, maxByBucket } from "./sequence";

describe("extractSequenceValue", () => {
  it("reads the trailing run of digits as the sequence position", () => {
    expect(extractSequenceValue("INV-2024-0032")).toBe(32);
    expect(extractSequenceValue("BILLDU118")).toBe(118);
    expect(extractSequenceValue("2026-000007")).toBe(7);
  });

  it("ignores digits that are not at the end of the number", () => {
    // The year, not the sequence, sits at the end of the digit run check —
    // only the *last* run counts, so "2024" here is not mistaken for it.
    expect(extractSequenceValue("2024-INV-9")).toBe(9);
  });

  it("returns null for a number with no digits, or a zero position", () => {
    expect(extractSequenceValue("INVOICE")).toBeNull();
    expect(extractSequenceValue("INV-000")).toBeNull();
  });
});

describe("maxByBucket", () => {
  it("keeps the highest sequence value per (document type, period) bucket", () => {
    const buckets = maxByBucket([
      { documentType: "invoice", periodKey: "2026", sequenceValue: 5 },
      { documentType: "invoice", periodKey: "2026", sequenceValue: 12 },
      { documentType: "invoice", periodKey: "2026", sequenceValue: 3 },
      { documentType: "invoice", periodKey: "2025", sequenceValue: 40 },
      { documentType: "estimate", periodKey: "2026", sequenceValue: 1 },
    ]);

    expect(buckets.get("invoice:2026")?.sequenceValue).toBe(12);
    expect(buckets.get("invoice:2025")?.sequenceValue).toBe(40);
    expect(buckets.get("estimate:2026")?.sequenceValue).toBe(1);
    expect(buckets.size).toBe(3);
  });
});
