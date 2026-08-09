import { describe, expect, it } from "vitest";

import { toMajorString } from "@/lib/money/money";
import { calculateDocumentTotals } from "@/lib/money/totals";

import { creditNoteTotals, negateLines, type CreditableLine } from "./credit-note";

/**
 * `createCreditNoteAction` calls exactly this function on an invoice's stored
 * lines. This is the unit-tested proof §4.4 asks for: crediting an invoice in
 * full must reduce the client's balance by precisely the invoice's total, in
 * both directions and down to the minor unit — not an approximation.
 */
const invoiceLines: CreditableLine[] = [
  { quantity: "3", unitPrice: "25.00", discountPercent: "0", taxRatePercent: "20" },
  { quantity: "1", unitPrice: "10.99", discountPercent: "10", taxRatePercent: "5" },
];

describe("credit note negation", () => {
  it("negates only the unit price, leaving quantity, discount and tax rate untouched", () => {
    const [first, second] = negateLines(invoiceLines);
    expect(first!.quantity).toBe("3");
    expect(String(first!.unitPrice)).toBe("-25");
    expect(first!.discountPercent).toBe("0");
    expect(first!.taxRatePercent).toBe("20");
    expect(String(second!.unitPrice)).toBe("-10.99");
    expect(second!.discountPercent).toBe("10");
  });

  it("produces totals that are the exact negation of the invoice's own totals", () => {
    const invoiceTotals = calculateDocumentTotals({ currency: "GBP", lines: invoiceLines });
    const credited = creditNoteTotals("GBP", invoiceLines);

    expect(credited.subtotal.amount).toBe(-invoiceTotals.subtotal.amount);
    expect(credited.discountTotal.amount).toBe(-invoiceTotals.discountTotal.amount);
    expect(credited.netTotal.amount).toBe(-invoiceTotals.netTotal.amount);
    expect(credited.taxTotal.amount).toBe(-invoiceTotals.taxTotal.amount);
    expect(credited.total.amount).toBe(-invoiceTotals.total.amount);

    // Concretely, not just "the negative of whatever the other test computed":
    // 3 × £25 = £75 at 20% tax is £90; 1 × £10.99 less 10% discount, at 5%
    // tax, is £9.89 net + £0.49 tax = £10.38.
    expect(toMajorString(invoiceTotals.total)).toBe("100.38");
    expect(toMajorString(credited.total)).toBe("-100.38");
  });

  it("a client's outstanding balance nets to zero once an invoice is credited in full", () => {
    const invoiceTotals = calculateDocumentTotals({ currency: "GBP", lines: invoiceLines });
    const credited = creditNoteTotals("GBP", invoiceLines);

    // This is the arithmetic `summariseClientDocuments` and the reports
    // rollup perform: add every issued document's total for the client.
    const outstandingAfterCredit = invoiceTotals.total.amount + credited.total.amount;
    expect(outstandingAfterCredit).toBe(0);
  });

  it("a partial credit reduces the balance by exactly the credited lines, no more", () => {
    const invoiceTotals = calculateDocumentTotals({ currency: "GBP", lines: invoiceLines });
    const partialCredit = creditNoteTotals("GBP", [invoiceLines[0]!]);

    const remaining = invoiceTotals.total.amount + partialCredit.total.amount;
    // Crediting only the first line leaves the second line's total owed.
    const secondLineOnly = calculateDocumentTotals({ currency: "GBP", lines: [invoiceLines[1]!] });
    expect(remaining).toBe(secondLineOnly.total.amount);
  });
});
