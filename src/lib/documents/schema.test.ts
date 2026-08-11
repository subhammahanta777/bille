import { describe, expect, it } from "vitest";

import { toMajorString } from "@/lib/money/money";

import {
  documentDraftInputSchema,
  documentInputSchema,
  emptyDocumentFormState,
  paymentInputSchema,
  totalsFor,
} from "./schema";

const validDocument = {
  documentType: "invoice",
  clientId: "3f2504e0-4f89-11d3-9a0c-0305e82c3301",
  issueDate: "2026-04-01",
  dueDate: "2026-04-15",
  currency: "GBP",
  lines: [
    { description: "Consultancy", quantity: "2", unitPrice: "850.00", taxRatePercent: "20" },
  ],
};

describe("documentInputSchema", () => {
  it("accepts a well-formed document", () => {
    const parsed = documentInputSchema.safeParse(validDocument);
    expect(parsed.success).toBe(true);
  });

  it("refuses a line with no description", () => {
    const parsed = documentInputSchema.safeParse({
      ...validDocument,
      lines: [{ ...validDocument.lines[0], description: "" }],
    });
    expect(parsed.success).toBe(false);
  });

  it("refuses a due date before the issue date", () => {
    const parsed = documentInputSchema.safeParse({
      ...validDocument,
      dueDate: "2026-03-01",
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues[0]?.path).toEqual(["dueDate"]);
    }
  });

  it("refuses a document with no lines", () => {
    const parsed = documentInputSchema.safeParse({ ...validDocument, lines: [] });
    expect(parsed.success).toBe(false);
  });

  it("refuses a quantity that is not a number", () => {
    const parsed = documentInputSchema.safeParse({
      ...validDocument,
      lines: [{ ...validDocument.lines[0], quantity: "two" }],
    });
    expect(parsed.success).toBe(false);
  });

  it("refuses a currency that is not an ISO code", () => {
    const parsed = documentInputSchema.safeParse({ ...validDocument, currency: "pounds" });
    expect(parsed.success).toBe(false);
  });

  it("refuses a discount over 100 percent", () => {
    const parsed = documentInputSchema.safeParse({
      ...validDocument,
      lines: [{ ...validDocument.lines[0], discountPercent: "120" }],
    });
    expect(parsed.success).toBe(false);
  });

  // The editor's per-document theme picker (§5.1.2's document rung) sends
  // this field directly on the payload it already submits — this is the
  // contract that wiring relies on.
  it("accepts a themeId, for the editor's per-document theme override", () => {
    const parsed = documentInputSchema.safeParse({
      ...validDocument,
      themeId: "3f2504e0-4f89-11d3-9a0c-0305e82c3301",
    });
    expect(parsed.success).toBe(true);
  });

  it("accepts an empty themeId — 'use the account/document-type default'", () => {
    const parsed = documentInputSchema.safeParse({ ...validDocument, themeId: "" });
    expect(parsed.success).toBe(true);
  });

  it("refuses a themeId that is not a uuid", () => {
    const parsed = documentInputSchema.safeParse({ ...validDocument, themeId: "not-a-uuid" });
    expect(parsed.success).toBe(false);
  });

  // The editor's per-document logo picker (§5.1.3's document rung) sends
  // this field directly on the payload it already submits — this is the
  // contract that wiring relies on.
  it("accepts a brandAssetId, for the editor's per-document logo override", () => {
    const parsed = documentInputSchema.safeParse({
      ...validDocument,
      brandAssetId: "3f2504e0-4f89-11d3-9a0c-0305e82c3301",
    });
    expect(parsed.success).toBe(true);
  });

  it("accepts an empty brandAssetId — 'use the theme's/account's default'", () => {
    const parsed = documentInputSchema.safeParse({ ...validDocument, brandAssetId: "" });
    expect(parsed.success).toBe(true);
  });

  it("refuses a brandAssetId that is not a uuid", () => {
    const parsed = documentInputSchema.safeParse({ ...validDocument, brandAssetId: "not-a-uuid" });
    expect(parsed.success).toBe(false);
  });

  // Every field inside a line is capped; without a cap on the array itself a
  // caller posting the payload directly makes every totals pass and every
  // render cost whatever they choose. Both schemas, because the draft one is
  // reachable with the same payload and one intent field changed.
  it("caps how many lines a document may carry", () => {
    const line = validDocument.lines[0];
    const atCap = Array.from({ length: 200 }, () => ({ ...line }));
    const overCap = [...atCap, { ...line }];

    expect(documentInputSchema.safeParse({ ...validDocument, lines: atCap }).success).toBe(true);
    expect(documentInputSchema.safeParse({ ...validDocument, lines: overCap }).success).toBe(false);
    expect(documentDraftInputSchema.safeParse({ ...validDocument, lines: overCap }).success).toBe(
      false,
    );
  });

  it("accepts a layout template override, an empty one, and rejects an unknown one", () => {
    expect(
      documentInputSchema.safeParse({ ...validDocument, layoutTemplateKey: "compact" }).success,
    ).toBe(true);
    // Empty means "use the theme's own layout" — the field is optional.
    expect(
      documentInputSchema.safeParse({ ...validDocument, layoutTemplateKey: "" }).success,
    ).toBe(true);
    expect(
      documentInputSchema.safeParse({ ...validDocument, layoutTemplateKey: "fancy" }).success,
    ).toBe(false);
  });
});

describe("documentDraftInputSchema", () => {
  it("accepts an untouched new-document line — a blank description must not block a draft save", () => {
    const parsed = documentDraftInputSchema.safeParse({
      ...validDocument,
      clientId: null,
      lines: [{ description: "", quantity: "1", unitPrice: "0", taxRatePercent: "0" }],
    });
    expect(parsed.success).toBe(true);
  });

  it("still refuses a document with no lines at all", () => {
    const parsed = documentDraftInputSchema.safeParse({ ...validDocument, lines: [] });
    expect(parsed.success).toBe(false);
  });
});

describe("totalsFor", () => {
  it("produces the same figures the money engine would", () => {
    const totals = totalsFor({
      currency: "GBP",
      lines: [
        {
          description: "Consultancy",
          quantity: "2",
          unit: "day",
          unitPrice: "850.00",
          discountPercent: "0",
          taxRatePercent: "20",
          productId: null,
        },
      ],
    });

    expect(toMajorString(totals.netTotal)).toBe("1700.00");
    expect(toMajorString(totals.taxTotal)).toBe("340.00");
    expect(toMajorString(totals.total)).toBe("2040.00");
  });

  it("applies a deposit percentage to the gross total", () => {
    const totals = totalsFor({
      currency: "GBP",
      depositPercent: "25",
      lines: [
        {
          description: "Build",
          quantity: "1",
          unit: "",
          unitPrice: "1000.00",
          discountPercent: "0",
          taxRatePercent: "20",
          productId: null,
        },
      ],
    });

    expect(toMajorString(totals.total)).toBe("1200.00");
    expect(totals.deposit && toMajorString(totals.deposit)).toBe("300.00");
    expect(toMajorString(totals.balanceAfterDeposit)).toBe("900.00");
  });

  it("ignores a blank deposit rather than treating it as zero percent", () => {
    const totals = totalsFor({
      currency: "GBP",
      depositPercent: "",
      lines: [
        {
          description: "Build",
          quantity: "1",
          unit: "",
          unitPrice: "100.00",
          discountPercent: "0",
          taxRatePercent: "0",
          productId: null,
        },
      ],
    });

    expect(totals.deposit).toBeNull();
  });
});

describe("emptyDocumentFormState", () => {
  // The optional `upgrade` flag (for the cap-wall plans link) must not disturb
  // the idle starting state the editor seeds `useActionState` with.
  it("is idle with no upgrade flag set", () => {
    expect(emptyDocumentFormState.status).toBe("idle");
    expect(emptyDocumentFormState.upgrade).toBeUndefined();
  });
});

describe("paymentInputSchema", () => {
  it("accepts a payment in major units", () => {
    const parsed = paymentInputSchema.safeParse({
      documentId: "3f2504e0-4f89-11d3-9a0c-0305e82c3301",
      amount: "1200.50",
      paidAt: "2026-04-20",
      method: "bank_transfer",
    });
    expect(parsed.success).toBe(true);
  });

  it("refuses an unknown payment method", () => {
    const parsed = paymentInputSchema.safeParse({
      documentId: "3f2504e0-4f89-11d3-9a0c-0305e82c3301",
      amount: "10.00",
      paidAt: "2026-04-20",
      method: "crypto",
    });
    expect(parsed.success).toBe(false);
  });
});
