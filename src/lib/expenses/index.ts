/**
 * The expenses module's server-side surface.
 *
 * `import { getExpenseTotalsForPeriod, totalsForCurrency } from "@/lib/expenses"`
 * is what the reporting dashboard wants: expenses for a period as Money,
 * grouped by currency, ready to subtract from revenue.
 *
 * **This barrel reaches `server-only` code.** A client component must import
 * the pure modules directly — `./form-schema`, `./constants`, `./periods`,
 * `./filters`, `./amounts`, `./totals` — all of which are free of database and
 * request dependencies. `./actions` is deliberately not re-exported here: it is
 * a `"use server"` module and importing it directly keeps the action references
 * traceable.
 */

export {
  countAllExpenses,
  getExpenseById,
  getExpenseReceiptForDownload,
  getExpenseTotalsForFilters,
  getExpenseTotalsForPeriod,
  listClientsForExpenses,
  listExpenseCategories,
  listExpenses,
  type ExpenseCategoryCount,
  type ExpenseDetail,
  type ExpenseListPage,
  type ExpenseListRow,
  type ExpenseReceipt,
  type ExpenseTotalsOptions,
} from "./queries";

export { requireExpenseAccess, requireExpenseManagement } from "./access";

export {
  aggregateExpenseTotals,
  expenseTotalsFromRows,
  isMultiCurrency,
  parseMinorUnits,
  totalsForCurrency,
  type ExpenseCurrencyTotals,
  type ExpenseTotalsForPeriod,
  type ExpenseTotalsInputRow,
} from "./totals";

export {
  expenseAmountsFromRow,
  normalizeTaxRate,
  resolveExpenseAmounts,
  type ExpenseAmounts,
  type ExpenseTaxInput,
  type ExpenseTaxMode,
} from "./amounts";

export {
  DEFAULT_PERIOD,
  PERIOD_OPTIONS,
  describePeriod,
  formatIsoDate,
  parsePeriodKey,
  resolvePeriod,
  todayIso,
  type PeriodKey,
  type ResolvedPeriod,
} from "./periods";

export {
  expenseFiltersToQuery,
  hasActiveFilters,
  parseExpenseFilters,
  type ExpenseFilters,
} from "./filters";
