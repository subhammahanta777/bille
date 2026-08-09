/**
 * Expense aggregation.
 *
 * The pure half of `getExpenseTotalsForPeriod()` (see `./queries.ts`), kept
 * separate so it can be unit-tested without a database and imported by a
 * worker or a report generator that has no request context.
 *
 * **Why totals are grouped by currency.** An expense carries its own currency,
 * and this application stores no FX rates. Adding £10 to €10 to produce "20" of
 * nothing is worse than useless in a ledger, so the aggregate is a list of
 * per-currency totals and the caller decides how to present them. `add()` in
 * the money engine refuses to mix currencies for the same reason.
 */

import { add, money, zero, type Money } from "@/lib/money/money";

export interface ExpenseCurrencyTotals {
  currency: string;
  /** Number of expenses in this currency. */
  count: number;
  /** Sum of net amounts. */
  net: Money;
  /** Sum of recoverable tax. */
  tax: Money;
  /** `net + tax` — the cash that actually left the business. */
  gross: Money;
}

export interface ExpenseTotalsForPeriod {
  /** Inclusive bounds the totals were computed over; null means open-ended. */
  from: string | null;
  to: string | null;
  /** Total number of expenses across every currency. */
  count: number;
  /** One entry per currency present in the period, largest gross first. */
  byCurrency: ExpenseCurrencyTotals[];
}

/** A row as the database hands it back: sums arrive as strings from Postgres. */
export interface RawExpenseTotalsRow {
  currency: string;
  netMinorUnits: unknown;
  taxMinorUnits: unknown;
  count: unknown;
}

export class ExpenseTotalsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExpenseTotalsError";
  }
}

/**
 * Parses a minor-unit value that may arrive as a string.
 *
 * `sum(bigint)` in Postgres returns `numeric`, which postgres.js delivers as a
 * string precisely so nothing is silently truncated. Converting it needs the
 * same care the money engine takes: integer, and inside the safe range.
 */
export function parseMinorUnits(value: unknown, label = "amount"): number {
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) {
      throw new ExpenseTotalsError(`${label} ${value} is not a safe integer.`);
    }
    return value;
  }

  if (typeof value === "bigint") {
    if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
      throw new ExpenseTotalsError(`${label} ${value} exceeds the safe integer range.`);
    }
    return Number(value);
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!/^-?\d+$/.test(trimmed)) {
      throw new ExpenseTotalsError(`${label} "${value}" is not an integer minor-unit value.`);
    }
    const parsed = Number(trimmed);
    if (!Number.isSafeInteger(parsed)) {
      throw new ExpenseTotalsError(`${label} ${trimmed} exceeds the safe integer range.`);
    }
    return parsed;
  }

  if (value === null || value === undefined) return 0;

  throw new ExpenseTotalsError(`${label} of type ${typeof value} cannot be read as minor units.`);
}

function parseCount(value: unknown): number {
  const parsed = parseMinorUnits(value, "count");
  if (parsed < 0) throw new ExpenseTotalsError(`count ${parsed} cannot be negative.`);
  return parsed;
}

/** Largest spend first; currency code breaks ties so the order is stable. */
function byGrossDescending(a: ExpenseCurrencyTotals, b: ExpenseCurrencyTotals): number {
  if (a.gross.amount !== b.gross.amount) return b.gross.amount - a.gross.amount;
  return a.currency.localeCompare(b.currency);
}

/** Builds the period totals from grouped database rows. */
export function expenseTotalsFromRows(
  rows: readonly RawExpenseTotalsRow[],
  period: { from: string | null; to: string | null },
): ExpenseTotalsForPeriod {
  const byCurrency = rows.map((row) => {
    const net = money(parseMinorUnits(row.netMinorUnits, "net"), row.currency);
    const tax = money(parseMinorUnits(row.taxMinorUnits, "tax"), row.currency);
    return {
      currency: row.currency,
      count: parseCount(row.count),
      net,
      tax,
      gross: add(net, tax),
    } satisfies ExpenseCurrencyTotals;
  });

  return {
    from: period.from,
    to: period.to,
    count: byCurrency.reduce((total, row) => total + row.count, 0),
    byCurrency: byCurrency.sort(byGrossDescending),
  };
}

/** An expense as the in-memory aggregator needs to see it. */
export interface ExpenseTotalsInputRow {
  currency: string;
  amount: number;
  taxAmount: number;
}

/**
 * Aggregates expenses already in memory — the same result the SQL path
 * produces, for callers holding rows rather than a query (a CSV import
 * preview, a report that has already loaded the period).
 */
export function aggregateExpenseTotals(
  rows: readonly ExpenseTotalsInputRow[],
  period: { from: string | null; to: string | null } = { from: null, to: null },
): ExpenseTotalsForPeriod {
  const grouped = new Map<string, { net: Money; tax: Money; count: number }>();

  for (const row of rows) {
    const running = grouped.get(row.currency) ?? {
      net: zero(row.currency),
      tax: zero(row.currency),
      count: 0,
    };
    grouped.set(row.currency, {
      net: add(running.net, money(row.amount, row.currency)),
      tax: add(running.tax, money(row.taxAmount, row.currency)),
      count: running.count + 1,
    });
  }

  const byCurrency = [...grouped.entries()]
    .map(([currency, totals]) => ({
      currency,
      count: totals.count,
      net: totals.net,
      tax: totals.tax,
      gross: add(totals.net, totals.tax),
    }))
    .sort(byGrossDescending);

  return {
    from: period.from,
    to: period.to,
    count: rows.length,
    byCurrency,
  };
}

/**
 * The totals for one currency, zeroed when the period contains none of it.
 *
 * Reporting needs "expenses in GBP this quarter" to be a Money it can subtract
 * from revenue, not a possibly-undefined row.
 */
export function totalsForCurrency(
  totals: ExpenseTotalsForPeriod,
  currency: string,
): ExpenseCurrencyTotals {
  const found = totals.byCurrency.find((row) => row.currency === currency);
  if (found) return found;
  return {
    currency,
    count: 0,
    net: zero(currency),
    tax: zero(currency),
    gross: zero(currency),
  };
}

/** True when the period contains more than one currency (the UI warns on this). */
export function isMultiCurrency(totals: ExpenseTotalsForPeriod): boolean {
  return totals.byCurrency.length > 1;
}
