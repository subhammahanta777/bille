import { describe, expect, it } from "vitest";

import {
  clientColumnValues,
  clientErrorMessages,
  clientFieldErrors,
  clientFormValuesFromFormData,
  clientInputSchema,
  emptyClientFormValues,
} from "./schema";

function parse(values: Record<string, string>) {
  return clientInputSchema.safeParse(values);
}

describe("clientInputSchema", () => {
  it("requires a company name", () => {
    const result = parse({ companyName: "   " });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(clientFieldErrors(result.error).companyName).toBe("Enter the company name.");
    }
  });

  it("trims values and turns blanks into undefined", () => {
    const result = parse({ companyName: "  Acme Ltd  ", contactPerson: "  ", email: "" });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.companyName).toBe("Acme Ltd");
      expect(result.data.contactPerson).toBeUndefined();
      expect(result.data.email).toBeUndefined();
    }
  });

  it("rejects a malformed email", () => {
    const result = parse({ companyName: "Acme", email: "jane at acme" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(clientFieldErrors(result.error).email).toContain("valid email");
    }
  });

  it("upper-cases the currency and the country code", () => {
    const result = parse({ companyName: "Acme", currency: "gbp", billingCountry: "gb" });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.currency).toBe("GBP");
      expect(result.data.billingCountry).toBe("GB");
    }
  });

  it("rejects a currency that is not a three-letter code", () => {
    expect(parse({ companyName: "Acme", currency: "pounds" }).success).toBe(false);
    expect(parse({ companyName: "Acme", billingCountry: "GBR" }).success).toBe(false);
  });

  it("coerces payment terms to a whole number of days", () => {
    const result = parse({ companyName: "Acme", defaultPaymentTermsDays: "14" });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.defaultPaymentTermsDays).toBe(14);

    expect(parse({ companyName: "Acme", defaultPaymentTermsDays: "-1" }).success).toBe(false);
    expect(parse({ companyName: "Acme", defaultPaymentTermsDays: "9.5" }).success).toBe(false);
    expect(parse({ companyName: "Acme", defaultPaymentTermsDays: "soon" }).success).toBe(false);
  });

  it("treats missing payment terms as unset rather than zero", () => {
    const result = parse({ companyName: "Acme", defaultPaymentTermsDays: "" });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.defaultPaymentTermsDays).toBeUndefined();
  });

  it("enforces field length limits", () => {
    const result = parse({ companyName: "A".repeat(201) });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(clientFieldErrors(result.error).companyName).toContain("200 characters");
    }
  });

  it("labels each problem for the import report", () => {
    const result = parse({ companyName: "", email: "nope" });
    expect(result.success).toBe(false);
    if (!result.success) {
      const messages = clientErrorMessages(result.error);
      expect(messages).toHaveLength(2);
      expect(messages[0]).toMatch(/^Company name: /);
      expect(messages[1]).toMatch(/^Email: /);
    }
  });
});

describe("clientColumnValues", () => {
  it("writes an explicit null for every unset field", () => {
    const parsed = clientInputSchema.parse({ companyName: "Acme" });
    const columns = clientColumnValues(parsed);

    // Explicit nulls matter: drizzle skips undefined keys on update, which would
    // silently keep the previous value when a field is cleared.
    expect(columns.contactPerson).toBeNull();
    expect(columns.email).toBeNull();
    expect(columns.notes).toBeNull();
    expect(columns.defaultPaymentTermsDays).toBeNull();
    expect(Object.values(columns)).not.toContain(undefined);
  });

  it("defaults the currency to the account default", () => {
    const parsed = clientInputSchema.parse({ companyName: "Acme" });
    expect(clientColumnValues(parsed).currency).toBe("GBP");
  });
});

describe("form values", () => {
  it("starts empty apart from the default currency", () => {
    const values = emptyClientFormValues();
    expect(values.companyName).toBe("");
    expect(values.currency).toBe("GBP");
  });

  it("reads only the known fields off a FormData", () => {
    const formData = new FormData();
    formData.set("companyName", "Acme");
    formData.set("email", "a@example.com");
    formData.set("somethingElse", "ignored");

    const values = clientFormValuesFromFormData(formData);
    expect(values.companyName).toBe("Acme");
    expect(values.email).toBe("a@example.com");
    expect(values.phone).toBe("");
    expect("somethingElse" in values).toBe(false);
  });
});
