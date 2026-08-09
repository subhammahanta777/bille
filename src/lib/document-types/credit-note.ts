/**
 * The credit note's one piece of arithmetic: negate an invoice's lines.
 *
 * Pure — no database — so `createCreditNoteAction` and its test call the exact
 * same function. Negating happens once, on the unit price of each line; every
 * other figure (gross, discount, tax, the document total) is then derived by
 * `calculateDocumentTotals`, the same money engine that totalled the invoice,
 * so a negative net and a negative tax fall out of the existing rounding
 * policy rather than a second, hand-written one.
 */

import { decimal } from "@/lib/money/money";
import { calculateDocumentTotals, type DocumentTotals, type LineItemInput } from "@/lib/money/totals";

export interface CreditableLine {
  quantity: string;
  unitPrice: string;
  discountPercent: string;
  taxRatePercent: string;
}

/** Each line with its unit price sign flipped. Quantity, discount and tax rate are untouched. */
export function negateLines(lines: readonly CreditableLine[]): LineItemInput[] {
  return lines.map((line) => ({
    quantity: line.quantity,
    unitPrice: decimal(line.unitPrice).negated(),
    discountPercent: line.discountPercent,
    taxRatePercent: line.taxRatePercent,
  }));
}

/** The credit note's totals: crediting `lines` in full, in the given currency. */
export function creditNoteTotals(currency: string, lines: readonly CreditableLine[]): DocumentTotals {
  return calculateDocumentTotals({ currency, lines: negateLines(lines) });
}
