import { describe, expect, it } from "vitest";

import { money } from "@/lib/money/money";

import { applyDeliveryTokens, buildDeliveryTokens, DEFAULT_BODY_TEMPLATE, DEFAULT_SUBJECT_TEMPLATE } from "./tokens";

describe("buildDeliveryTokens / applyDeliveryTokens", () => {
  const tokens = buildDeliveryTokens({
    documentTypeLabel: "Invoice",
    number: "INV-26-004",
    businessName: "Rowe Studio Ltd",
    clientContact: "Priya Shah",
    clientCompany: "Shah & Co",
    total: money(144000, "GBP"),
    issueDate: "2026-04-14",
    dueDate: "2026-04-28",
    locale: "en-GB",
  });

  it("substitutes every recognised token", () => {
    expect(applyDeliveryTokens(DEFAULT_SUBJECT_TEMPLATE, tokens)).toBe(
      "Invoice INV-26-004 from Rowe Studio Ltd",
    );
    expect(applyDeliveryTokens(DEFAULT_BODY_TEMPLATE, tokens)).toContain(
      "Hello Priya Shah,",
    );
    expect(applyDeliveryTokens(DEFAULT_BODY_TEMPLATE, tokens)).toContain("£1,440.00");
    expect(applyDeliveryTokens(DEFAULT_BODY_TEMPLATE, tokens)).toContain("28 Apr 2026");
  });

  it("leaves an unrecognised token untouched rather than dropping it", () => {
    expect(applyDeliveryTokens("Hi {{clientContact}}, ref {{poNumber}}", tokens)).toBe(
      "Hi Priya Shah, ref {{poNumber}}",
    );
  });

  it("falls back to 'draft' and an em dash when the document has no number or due date yet", () => {
    const draftTokens = buildDeliveryTokens({
      documentTypeLabel: "Invoice",
      number: null,
      businessName: "Rowe Studio Ltd",
      clientContact: "Priya Shah",
      clientCompany: "Shah & Co",
      total: money(0, "GBP"),
      issueDate: "2026-04-14",
      dueDate: null,
      locale: "en-GB",
    });

    expect(draftTokens.number).toBe("draft");
    expect(draftTokens.dueDate).toBe("—");
  });
});
