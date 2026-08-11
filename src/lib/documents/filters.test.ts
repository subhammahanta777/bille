import { describe, expect, it } from "vitest";

import {
  ESTIMATE_FILTERS,
  INVOICE_FILTERS,
  filtersForTypes,
  parseDocumentFilter,
} from "./types";

/**
 * Which filter chips a list offers.
 *
 * `/estimates` offered "All · Draft · Paid · Unpaid · Overdue" — the invoice
 * set. An estimate is never paid, unpaid or overdue; it is waiting on a yes or
 * a no. Three of those five chips could only ever return an empty list, and the
 * two states an estimate does have — accepted and declined — were absent from
 * the list despite already existing in `documentStatusEnum` and already being
 * set by the accept/decline actions.
 */
describe("filtersForTypes", () => {
  it("offers payment filters for invoices", () => {
    expect(filtersForTypes(["invoice"])).toEqual(INVOICE_FILTERS);
    expect(filtersForTypes(["invoice"])).toContain("overdue");
  });

  it("offers decision filters for estimates — the reported defect", () => {
    const filters = filtersForTypes(["estimate", "pro_forma"]);
    expect(filters).toEqual(ESTIMATE_FILTERS);
    expect(filters).toContain("accepted");
    expect(filters).toContain("declined");
    // The three that could only ever come back empty.
    expect(filters).not.toContain("paid");
    expect(filters).not.toContain("unpaid");
    expect(filters).not.toContain("overdue");
  });

  it("falls back to payment filters for a mixed or unscoped list", () => {
    // `/documents` shows everything, where money filters are the useful ones.
    expect(filtersForTypes(["invoice", "estimate"])).toEqual(INVOICE_FILTERS);
    expect(filtersForTypes([])).toEqual(INVOICE_FILTERS);
  });

  it("treats a pro-forma-only list as a decision list", () => {
    expect(filtersForTypes(["pro_forma"])).toEqual(ESTIMATE_FILTERS);
  });
});

describe("parseDocumentFilter", () => {
  it("keeps a filter the list offers", () => {
    expect(parseDocumentFilter("accepted", ESTIMATE_FILTERS)).toBe("accepted");
    expect(parseDocumentFilter("overdue", INVOICE_FILTERS)).toBe("overdue");
  });

  it("rejects a filter this list does not offer", () => {
    // Otherwise /invoices?filter=accepted renders a chip row with nothing
    // selected, and a result set the UI cannot explain.
    expect(parseDocumentFilter("accepted", INVOICE_FILTERS)).toBe("all");
    expect(parseDocumentFilter("overdue", ESTIMATE_FILTERS)).toBe("all");
  });

  it("falls back to all for junk", () => {
    expect(parseDocumentFilter("'; drop table documents; --", INVOICE_FILTERS)).toBe("all");
    expect(parseDocumentFilter(undefined, INVOICE_FILTERS)).toBe("all");
    expect(parseDocumentFilter(null, ESTIMATE_FILTERS)).toBe("all");
  });
});
