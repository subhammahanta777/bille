import { describe, expect, it } from "vitest";

import type { DocumentDetailJson } from "@/lib/api/resources/documents";

import { mapDocumentToXeroInvoice } from "./invoice-mapper";

function money(amount: string, minorUnits: number, currency = "GBP") {
  return { amount, minorUnits, currency };
}

function baseDocument(overrides: Partial<DocumentDetailJson> = {}): DocumentDetailJson {
  return {
    id: "11111111-1111-1111-1111-111111111111",
    documentType: "invoice",
    status: "unpaid",
    number: "INV-26-001",
    clientId: "22222222-2222-2222-2222-222222222222",
    issueDate: "2026-08-01",
    dueDate: "2026-08-15",
    currency: "GBP",
    total: money("120.00", 12000),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    reference: null,
    deliveryDate: null,
    notes: null,
    footerText: null,
    paymentInstructions: null,
    taxBreakdown: [],
    subtotal: money("100.00", 10000),
    discountTotal: money("0.00", 0),
    netTotal: money("100.00", 10000),
    taxTotal: money("20.00", 2000),
    depositAmount: money("0.00", 0),
    depositPercent: null,
    sentAt: null,
    paidAt: null,
    client: { id: "22222222-2222-2222-2222-222222222222", companyName: "Acme Ltd", contactPerson: null, email: null },
    lines: [
      {
        id: "33333333-3333-3333-3333-333333333333",
        productId: null,
        description: "Consulting",
        quantity: "2",
        unit: "hour",
        unitPrice: "50.00",
        discountPercent: "0",
        taxRatePercent: "20",
        net: money("100.00", 10000),
        tax: money("20.00", 2000),
        total: money("120.00", 12000),
      },
    ],
    ...overrides,
  };
}

describe("mapDocumentToXeroInvoice", () => {
  it("maps status, contact, currency and lines", () => {
    const invoice = mapDocumentToXeroInvoice(baseDocument(), "xero-contact-id", () => "OUTPUT2");

    expect(invoice.contact).toEqual({ contactID: "xero-contact-id" });
    expect(invoice.status).toBe("AUTHORISED");
    expect(invoice.invoiceNumber).toBe("INV-26-001");
    expect(invoice.currencyCode).toBe("GBP");
    expect(invoice.lineItems).toHaveLength(1);

    const [line] = invoice.lineItems!;
    expect(line.description).toBe("Consulting");
    expect(line.quantity).toBe(2);
    expect(line.unitAmount).toBe(50);
    expect(line.taxAmount).toBe(20);
    expect(line.taxType).toBe("OUTPUT2");
  });

  it("maps a draft document to Xero DRAFT status", () => {
    const invoice = mapDocumentToXeroInvoice(baseDocument({ status: "draft" }), "id", () => undefined);
    expect(invoice.status).toBe("DRAFT");
  });

  it("omits taxType and still sends the exact tax amount when no Xero rate matches", () => {
    const invoice = mapDocumentToXeroInvoice(baseDocument(), "id", () => undefined);
    const [line] = invoice.lineItems!;
    expect(line.taxType).toBeUndefined();
    expect(line.taxAmount).toBe(20);
  });

  it("throws rather than silently sending a mismatched tax amount to Xero", () => {
    const doc = baseDocument({
      lines: [
        {
          id: "33333333-3333-3333-3333-333333333333",
          productId: null,
          description: "Consulting",
          quantity: "2",
          unit: "hour",
          unitPrice: "50.00",
          discountPercent: "0",
          taxRatePercent: "20",
          net: money("100.00", 10000),
          // minorUnits disagrees with amount — simulates precision loss / a corrupt value.
          tax: money("20.00", 1999),
          total: money("120.00", 12000),
        },
      ],
    });

    expect(() => mapDocumentToXeroInvoice(doc, "id", () => undefined)).toThrow(/lost precision/);
  });
});
