/**
 * Expense money: turning what the user typed into the integer minor units the
 * `expenses` table stores, and back again for display.
 *
 * Two things are non-negotiable here and are the reason this module exists at
 * all rather than being inlined into the Server Action:
 *
 *  1. No arithmetic on raw JS numbers. Everything goes through `src/lib/money`.
 *  2. Tax is never re-derived by hand. When the user gives a *rate*, the tax
 *     figure comes from `calculateDocumentTotals` — the same function the
 *     invoice side uses — so an expense at 20% rounds identically to an invoice
 *     line at 20%, including the half-up rule at the half-penny.
 */

import { add, decimal, fromMajor, money, type Money } from "@/lib/money/money";
import { calculateDocumentTotals } from "@/lib/money/totals";

/**
 * How the user expressed the tax on the receipt.
 *
 * `rate` covers the normal case (a VAT percentage). `amount` exists because
 * plenty of receipts print only a tax figure — a fuel receipt, a foreign
 * invoice with a rounded VAT line — and forcing that back through a percentage
 * would either lose pennies or invent a rate the receipt does not show.
 */
export type ExpenseTaxInput =
  | { mode: "rate"; percent: string }
  | { mode: "amount"; amountMajor: string };

export type ExpenseTaxMode = ExpenseTaxInput["mode"];

export interface ExpenseAmountsInput {
  currency: string;
  /** Net amount in MAJOR units, as typed: "128.40". */
  amountMajor: string;
  tax: ExpenseTaxInput;
}

export interface ExpenseAmounts {
  /** Net of tax. */
  net: Money;
  tax: Money;
  /** `net + tax` — what actually left the bank account. */
  gross: Money;
  /**
   * Canonical rate string for the `numeric(9,4)` column, or null when the user
   * gave a tax amount instead of a rate.
   */
  taxRatePercent: string | null;
}

/** Normalises "20.00" and 20 to the one spelling the column stores. */
export function normalizeTaxRate(percent: string): string {
  return decimal(percent).toDecimalPlaces(4).toString();
}

/**
 * Resolves a submitted expense into persistable Money values.
 *
 * Throws `MoneyError` / `CurrencyError` on malformed input; callers validate
 * with the zod schema first, so a throw here means a bug rather than a typo.
 */
export function resolveExpenseAmounts(input: ExpenseAmountsInput): ExpenseAmounts {
  const { currency, amountMajor, tax } = input;

  if (tax.mode === "amount") {
    const net = fromMajor(amountMajor, currency);
    const taxMoney = fromMajor(tax.amountMajor, currency);
    return { net, tax: taxMoney, gross: add(net, taxMoney), taxRatePercent: null };
  }

  // One line, quantity 1: the document engine's rounding policy, applied to a
  // single amount. Nothing about tax is recomputed locally.
  const totals = calculateDocumentTotals({
    currency,
    lines: [{ quantity: "1", unitPrice: amountMajor, taxRatePercent: tax.percent }],
  });

  return {
    net: totals.netTotal,
    tax: totals.taxTotal,
    gross: totals.total,
    taxRatePercent: normalizeTaxRate(tax.percent),
  };
}

/** The stored columns of an expense that carry money. */
export interface ExpenseMoneyRow {
  amount: number;
  taxAmount: number;
  currency: string;
}

/** Rehydrates the stored minor units into Money for display and aggregation. */
export function expenseAmountsFromRow(row: ExpenseMoneyRow): {
  net: Money;
  tax: Money;
  gross: Money;
} {
  const net = money(row.amount, row.currency);
  const tax = money(row.taxAmount, row.currency);
  return { net, tax, gross: add(net, tax) };
}
