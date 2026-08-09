import { describe, expect, it } from "vitest";

import { format } from "@/lib/money/money";

import {
  billingAddressLines,
  documentHref,
  documentStatusView,
  documentTypeLabel,
  formatBusinessDate,
  summariseClientDocuments,
  websiteHref,
  type DocumentSummaryInput,
} from "./format";

const ADDRESS = {
  billingAddressLine1: "1 High Street",
  billingAddressLine2: "Unit 4",
  billingCity: "London",
  billingRegion: "Greater London",
  billingPostalCode: "SW1A 1AA",
  billingCountry: "GB",
};

describe("billingAddressLines", () => {
  it("joins the city and postcode onto one line", () => {
    expect(billingAddressLines(ADDRESS)).toEqual([
      "1 High Street",
      "Unit 4",
      "London SW1A 1AA",
      "Greater London",
      "GB",
    ]);
  });

  it("drops the parts that are not set", () => {
    expect(
      billingAddressLines({
        ...ADDRESS,
        billingAddressLine2: null,
        billingRegion: "  ",
        billingCity: null,
      }),
    ).toEqual(["1 High Street", "SW1A 1AA", "GB"]);
  });

  it("returns nothing when there is no address at all", () => {
    expect(
      billingAddressLines({
        billingAddressLine1: null,
        billingAddressLine2: null,
        billingCity: null,
        billingRegion: null,
        billingPostalCode: null,
        billingCountry: null,
      }),
    ).toEqual([]);
  });
});

describe("websiteHref", () => {
  it("keeps an absolute URL as it is", () => {
    expect(websiteHref("https://acme.test/pricing")).toBe("https://acme.test/pricing");
    expect(websiteHref("http://acme.test")).toBe("http://acme.test");
  });

  it("adds a scheme to a bare hostname", () => {
    expect(websiteHref("acme.test")).toBe("https://acme.test");
    expect(websiteHref(" www.acme.co.uk/about ")).toBe("https://www.acme.co.uk/about");
  });

  it("refuses anything that is not linkable", () => {
    expect(websiteHref("")).toBeNull();
    expect(websiteHref("not a website")).toBeNull();
    expect(websiteHref("javascript:alert(1)")).toBeNull();
  });
});

describe("documentTypeLabel", () => {
  it("renders the schema's snake_case types as prose", () => {
    expect(documentTypeLabel("invoice")).toBe("Invoice");
    expect(documentTypeLabel("pro_forma")).toBe("Pro forma");
    expect(documentTypeLabel("credit_note")).toBe("Credit note");
  });
});

describe("documentStatusView", () => {
  it("uses the StatusPill for the five statuses it knows", () => {
    expect(documentStatusView("overdue")).toEqual({ kind: "pill", status: "overdue" });
    expect(documentStatusView("draft")).toEqual({ kind: "pill", status: "draft" });
  });

  it("falls back to a badge for the statuses the pill does not cover", () => {
    expect(documentStatusView("cancelled")).toEqual({
      kind: "badge",
      tone: "quiet",
      label: "Cancelled",
    });
    expect(documentStatusView("accepted").kind).toBe("badge");
  });
});

describe("documentHref", () => {
  it("sends invoices to the invoice section and everything else to documents", () => {
    expect(documentHref("invoice", "abc")).toBe("/invoices/abc");
    expect(documentHref("credit_note", "abc")).toBe("/documents/abc");
  });
});

describe("formatBusinessDate", () => {
  it("formats a calendar date without shifting it across a timezone", () => {
    // The trap: `new Date("2026-01-01")` is UTC midnight, which renders as
    // 31 Dec anywhere west of Greenwich.
    expect(formatBusinessDate("2026-01-01")).toBe("01 Jan 2026");
    expect(formatBusinessDate("2026-12-31")).toBe("31 Dec 2026");
  });

  it("accepts a timestamp-shaped value by reading only the date part", () => {
    expect(formatBusinessDate("2026-06-15T22:30:00Z")).toBe("15 Jun 2026");
  });

  it("shows an em dash for a missing date", () => {
    expect(formatBusinessDate(null)).toBe("—");
  });

  it("passes anything unparseable straight through", () => {
    expect(formatBusinessDate("not a date")).toBe("not a date");
  });
});

describe("summariseClientDocuments", () => {
  const documents: DocumentSummaryInput[] = [
    { status: "paid", currency: "GBP", totalAmount: 120_00 },
    { status: "unpaid", currency: "GBP", totalAmount: 45_50 },
    { status: "overdue", currency: "GBP", totalAmount: 10_25 },
    { status: "draft", currency: "GBP", totalAmount: 999_99 },
    { status: "cancelled", currency: "GBP", totalAmount: 500_00 },
    { status: "sent", currency: "EUR", totalAmount: 60_00 },
  ];

  it("counts every document, including drafts", () => {
    expect(summariseClientDocuments(documents).count).toBe(6);
  });

  it("excludes drafts and cancellations from the issued total", () => {
    const gbp = summariseClientDocuments(documents).byCurrency.find(
      (entry) => entry.currency === "GBP",
    );
    expect(gbp!.issued.amount).toBe(120_00 + 45_50 + 10_25);
  });

  it("counts sent, unpaid and overdue as outstanding", () => {
    const gbp = summariseClientDocuments(documents).byCurrency.find(
      (entry) => entry.currency === "GBP",
    );
    expect(gbp!.outstanding.amount).toBe(45_50 + 10_25);
  });

  it("keeps currencies apart instead of adding them together", () => {
    const summary = summariseClientDocuments(documents);
    expect(summary.byCurrency.map((entry) => entry.currency)).toEqual(["EUR", "GBP"]);

    const eur = summary.byCurrency.find((entry) => entry.currency === "EUR");
    expect(eur!.issued.amount).toBe(60_00);
    expect(eur!.outstanding.amount).toBe(60_00);
    expect(format(eur!.issued)).toBe("€60.00");
  });

  it("returns nothing for a client with no documents", () => {
    expect(summariseClientDocuments([])).toEqual({ count: 0, byCurrency: [] });
  });
});
