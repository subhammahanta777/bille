/**
 * Turning a parsed document row into what `calculateDocumentTotals` expects,
 * and the paid/unpaid/overdue status that goes with it (§8 — "preserving
 * paid, unpaid, and overdue statuses and running totals").
 *
 * A migrated document is a *summary*, not an itemised invoice: the file gives
 * totals, not lines. It is handed to the money engine as a single line item
 * whose price, discount and tax rate are reverse-engineered from whichever
 * figures the file supplied — still the engine doing the arithmetic, never a
 * hand-rolled `net + tax`. `totalMismatch` on the result says when that
 * reconstruction did not land on the exact figure the file stated, so the
 * dry-run preview can show it rather than silently substitute a number.
 *
 * Pure: no database, no `server-only`. Both the dry-run preview and the
 * commit call this, and they must compute the identical thing.
 */

import type { Decimal } from "decimal.js";

import { compare, decimal, fromMajor, toMajorString } from "@/lib/money/money";
import { calculateDocumentTotals, type DocumentTotals, type LineItemInput } from "@/lib/money/totals";
import type { DocumentStatus } from "@/db/schema";

import type { ParsedDocumentRow } from "./parse";
import { DOCUMENT_TYPE_META, todayIso } from "@/lib/documents/types";

/* -------------------------------------------------------------------------- */
/* Totals                                                                     */
/* -------------------------------------------------------------------------- */

export interface DerivedDocumentTotals {
  totals: DocumentTotals;
  line: LineItemInput;
  /** Set when the reconstructed total does not exactly match the file's. */
  totalMismatch: { fileTotal: string; computedTotal: string } | null;
  /** Set when the figures could not be totalled at all and were simplified. */
  simplified: boolean;
}

function ratioPercent(part: string, whole: string): string {
  const wholeDec = decimal(whole);
  if (wholeDec.isZero()) return "0";
  const ratio = decimal(part).dividedBy(wholeDec).times(100).toDecimalPlaces(4);
  // Negative or over 100 is outside what the engine's discount/tax accept —
  // the caller falls back to a simplified reconstruction in that case.
  return ratio.toString();
}

/** The single summary line a migrated document is represented by. */
function summaryLine(row: ParsedDocumentRow): LineItemInput {
  const { figures } = row;
  const discountTotal = figures.discountTotal ?? "0";

  let netTotal: string;
  if (figures.netTotal !== undefined) {
    netTotal = figures.netTotal;
  } else if (figures.taxTotal !== undefined) {
    netTotal = decimal(figures.total).minus(decimal(figures.taxTotal)).toString();
  } else if (figures.taxRatePercent !== undefined) {
    const divisor = decimal(1).plus(decimal(figures.taxRatePercent).dividedBy(100));
    netTotal = divisor.isZero()
      ? figures.total
      : decimal(figures.total).dividedBy(divisor).toDecimalPlaces(6).toString();
  } else {
    netTotal = figures.total;
  }

  const taxTotal =
    figures.taxTotal !== undefined
      ? figures.taxTotal
      : decimal(figures.total).minus(decimal(netTotal)).toString();

  const gross = decimal(netTotal).plus(decimal(discountTotal)).toString();
  const taxRatePercent = figures.taxRatePercent ?? ratioPercent(taxTotal, netTotal);
  const discountPercent = ratioPercent(discountTotal, gross);

  return { quantity: "1", unitPrice: gross, discountPercent, taxRatePercent };
}

/**
 * Best-effort reconstruction of a document's totals from whatever figures the
 * file supplied. Falls back to a single undiscounted, untaxed line — the
 * stated total and nothing else — when the figures do not make a valid line
 * (a negative discount, a tax rate the engine will not accept). That is a
 * deliberate simplification, not a silent one: `simplified` is set, and the
 * per-row report says so.
 *
 * ponytail: a genuinely malformed export (discount bigger than the gross, a
 * negative tax rate) degrades to "stated total, no breakdown" rather than
 * trying to solve for a self-consistent net/tax/discount triple. Upgrade to a
 * constraint solver if real exports need it — none seen so far do.
 */
export function deriveDocumentTotals(row: ParsedDocumentRow): DerivedDocumentTotals {
  const currency = row.currency;

  let line = summaryLine(row);
  let simplified = false;
  let totals: DocumentTotals;
  try {
    totals = calculateDocumentTotals({ currency, lines: [line] });
  } catch {
    line = { quantity: "1", unitPrice: row.figures.total, discountPercent: "0", taxRatePercent: "0" };
    simplified = true;
    totals = calculateDocumentTotals({ currency, lines: [line] });
  }

  const fileTotal = fromMajor(row.figures.total, currency);
  const totalMismatch =
    compare(totals.total, fileTotal) !== 0
      ? { fileTotal: row.figures.total, computedTotal: toMajorString(totals.total) }
      : null;

  return { totals, line, totalMismatch, simplified };
}

/* -------------------------------------------------------------------------- */
/* Status and payment                                                        */
/* -------------------------------------------------------------------------- */

export interface DerivedStatusPlan {
  status: DocumentStatus;
  /** Major-unit decimal string to record as a payment, or null for none. */
  paymentAmount: string | null;
  paidDate: string;
}

const NON_BILLABLE_STATUSES: readonly DocumentStatus[] = [
  "sent",
  "draft",
  "accepted",
  "declined",
  "cancelled",
];

/**
 * The status (and, for billable types, the payment) a migrated document
 * should carry. Mirrors the paid/overdue/unpaid rule already used when a live
 * payment is recorded (`recordPaymentAction` in `@/lib/documents/actions`):
 * paid once the balance is covered, overdue once the due date has passed
 * un-covered, unpaid otherwise. Historical figures decide the balance instead
 * of a live payments table, because there isn't one yet.
 */
export function deriveStatusPlan(row: ParsedDocumentRow, totals: DocumentTotals): DerivedStatusPlan {
  if (row.statusGiven && row.status === "cancelled") {
    return { status: "cancelled", paymentAmount: null, paidDate: row.issueDate };
  }

  if (!DOCUMENT_TYPE_META[row.documentType].billable) {
    const status =
      row.statusGiven && NON_BILLABLE_STATUSES.includes(row.status) ? row.status : "sent";
    return { status, paymentAmount: null, paidDate: row.issueDate };
  }

  const total: Decimal = decimal(toMajorString(totals.total));

  let paid: Decimal;
  if (row.figures.amountPaid !== undefined) {
    paid = decimal(row.figures.amountPaid);
  } else if (row.statusGiven && row.status === "paid") {
    paid = total;
  } else {
    paid = decimal(0);
  }

  const settled = paid.greaterThanOrEqualTo(total);
  const overdue = !settled && !!row.dueDate && row.dueDate < todayIso();
  const status: DocumentStatus = settled ? "paid" : overdue ? "overdue" : "unpaid";

  return {
    status,
    paymentAmount: paid.greaterThan(0) ? paid.toString() : null,
    paidDate: row.paidDate ?? row.dueDate ?? row.issueDate,
  };
}
