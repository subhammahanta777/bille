import { describe, expect, it } from "vitest";

import {
  blankExpenseValues,
  expenseInputSchema,
  expenseValuesFromRecord,
  normalizeAmountInput,
  taxInputFrom,
  type ExpenseFormValues,
} from "./form-schema";

function values(overrides: Partial<ExpenseFormValues> = {}): ExpenseFormValues {
  return blankExpenseValues({
    vendor: "Hetzner Online GmbH",
    expenseDate: "2026-08-09",
    amount: "128.40",
    taxRatePercent: "20",
    ...overrides,
  });
}

/** The first message for a field, or undefined. */
function errorFor(result: ReturnType<typeof expenseInputSchema.safeParse>, field: string) {
  if (result.success) return undefined;
  return result.error.issues.find((issue) => issue.path[0] === field)?.message;
}

describe("normalizeAmountInput", () => {
  it("accepts what people paste off a receipt", () => {
    expect(normalizeAmountInput(" 1,234.50 ")).toBe("1234.50");
    expect(normalizeAmountInput("£99.00")).toBe("99.00");
    expect(normalizeAmountInput("1 234")).toBe("1234");
  });
});

describe("expenseInputSchema", () => {
  it("accepts a well-formed expense", () => {
    const result = expenseInputSchema.safeParse(values());
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.vendor).toBe("Hetzner Online GmbH");
      expect(result.data.amount).toBe("128.40");
      expect(result.data.description).toBeNull();
      expect(result.data.clientId).toBeNull();
      expect(taxInputFrom(result.data)).toEqual({ mode: "rate", percent: "20" });
    }
  });

  it("requires a vendor and a real date", () => {
    expect(errorFor(expenseInputSchema.safeParse(values({ vendor: "  " })), "vendor")).toContain(
      "required",
    );
    expect(
      errorFor(expenseInputSchema.safeParse(values({ expenseDate: "2026-02-30" })), "expenseDate"),
    ).toBe("Enter a valid date.");
  });

  it("requires an amount that is actually a number", () => {
    expect(errorFor(expenseInputSchema.safeParse(values({ amount: "" })), "amount")).toContain(
      "required",
    );
    expect(errorFor(expenseInputSchema.safeParse(values({ amount: "abc" })), "amount")).toContain(
      "must be a number",
    );
    // Negative amounts are not expenses; a supplier credit is its own thing.
    expect(errorFor(expenseInputSchema.safeParse(values({ amount: "-10" })), "amount")).toContain(
      "must be a number",
    );
  });

  it("refuses more precision than the currency has", () => {
    expect(
      errorFor(expenseInputSchema.safeParse(values({ amount: "12.345" })), "amount"),
    ).toContain("at most 2 decimal places");

    expect(
      errorFor(
        expenseInputSchema.safeParse(values({ amount: "1200.5", currency: "JPY" })),
        "amount",
      ),
    ).toContain("no decimal places");

    expect(
      expenseInputSchema.safeParse(values({ amount: "10.500", currency: "KWD" })).success,
    ).toBe(true);
  });

  it("validates the tax rate when the mode is a rate", () => {
    expect(
      errorFor(expenseInputSchema.safeParse(values({ taxRatePercent: "" })), "taxRatePercent"),
    ).toContain("Enter a tax rate");
    expect(
      errorFor(expenseInputSchema.safeParse(values({ taxRatePercent: "120" })), "taxRatePercent"),
    ).toContain("above 100%");
    expect(expenseInputSchema.safeParse(values({ taxRatePercent: "0" })).success).toBe(true);
    expect(expenseInputSchema.safeParse(values({ taxRatePercent: "17.5" })).success).toBe(true);
  });

  it("validates the tax amount when the mode is an amount, and ignores the rate", () => {
    const result = expenseInputSchema.safeParse(
      values({ taxMode: "amount", taxAmount: "8.65", taxRatePercent: "nonsense" }),
    );

    expect(result.success).toBe(true);
    if (result.success) {
      expect(taxInputFrom(result.data)).toEqual({ mode: "amount", amountMajor: "8.65" });
    }

    expect(
      errorFor(
        expenseInputSchema.safeParse(values({ taxMode: "amount", taxAmount: "" })),
        "taxAmount",
      ),
    ).toContain("Enter the tax amount");
  });

  it("normalises the currency and rejects a code that is not one", () => {
    const result = expenseInputSchema.safeParse(values({ currency: "gbp" }));
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.currency).toBe("GBP");

    expect(errorFor(expenseInputSchema.safeParse(values({ currency: "pounds" })), "currency")).toBe(
      "Choose a currency.",
    );
  });

  it("collapses blank optional text to null", () => {
    const result = expenseInputSchema.safeParse(
      values({ description: "   ", category: "", reference: "", notes: "" }),
    );

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.description).toBeNull();
      expect(result.data.category).toBeNull();
      expect(result.data.reference).toBeNull();
      expect(result.data.notes).toBeNull();
    }
  });

  it("only accepts a payment method the database enum knows", () => {
    expect(expenseInputSchema.safeParse(values({ paymentMethod: "card" })).success).toBe(true);
    expect(expenseInputSchema.safeParse(values({ paymentMethod: "" })).success).toBe(true);
    expect(
      errorFor(expenseInputSchema.safeParse(values({ paymentMethod: "bitcoin" })), "paymentMethod"),
    ).toBe("Choose a payment method.");
  });

  it("only accepts a client id shaped like a uuid", () => {
    expect(
      expenseInputSchema.safeParse(
        values({ clientId: "3f2504e0-4f89-41d3-9a0c-0305e82c3301" }),
      ).success,
    ).toBe(true);
    expect(errorFor(expenseInputSchema.safeParse(values({ clientId: "42" })), "clientId")).toBe(
      "Choose a client.",
    );
  });

  it("caps free text rather than letting it into the column", () => {
    expect(
      errorFor(expenseInputSchema.safeParse(values({ vendor: "a".repeat(201) })), "vendor"),
    ).toContain("200 characters");
  });
});

describe("expenseValuesFromRecord", () => {
  const stored = {
    vendor: "Figma Inc.",
    description: "Design seats, annual",
    expenseDate: "2026-06-16",
    category: "Software",
    currency: "GBP",
    amount: 54000,
    taxAmount: 10800,
    taxRatePercent: "20.0000",
    paymentMethod: "card",
    reference: null,
    notes: null,
    clientId: null,
    isBillable: false,
  };

  it("maps stored minor units back onto the editor's controls", () => {
    const editor = expenseValuesFromRecord(stored);

    expect(editor.amount).toBe("540.00");
    expect(editor.taxAmount).toBe("108.00");
    // "20.0000" out of numeric(9,4) reads badly in a field.
    expect(editor.taxRatePercent).toBe("20");
    expect(editor.taxMode).toBe("rate");
  });

  it("round-trips back through validation unchanged", () => {
    const result = expenseInputSchema.safeParse(expenseValuesFromRecord(stored));
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.amount).toBe("540.00");
  });

  it("switches to amount mode when no rate was recorded", () => {
    const editor = expenseValuesFromRecord({ ...stored, taxRatePercent: null, taxAmount: 865 });
    expect(editor.taxMode).toBe("amount");
    expect(editor.taxAmount).toBe("8.65");
  });
});
