/**
 * List-view filter state, parsed out of the URL.
 *
 * The filters live in `searchParams` rather than in component state on purpose:
 * a filtered view is then linkable, survives a refresh, and the "Apply" control
 * is an ordinary `<form method="get">` that works before any JavaScript loads.
 *
 * Pure — parsing and serialising only, so it is unit-testable and importable
 * from a client component.
 */

import { EXPENSES_PAGE_SIZE, UNCATEGORISED_FILTER_VALUE } from "./constants";
import {
  DEFAULT_PERIOD,
  coerceIsoDate,
  parsePeriodKey,
  resolvePeriod,
  type PeriodKey,
  type ResolvedPeriod,
} from "./periods";

/** Next's `searchParams` shape. */
export type SearchParams = Record<string, string | string[] | undefined>;

export interface ExpenseFilters {
  periodKey: PeriodKey;
  /** Raw custom bounds, kept so the date inputs re-render what was typed. */
  customFrom: string | null;
  customTo: string | null;
  /** Resolved inclusive date bounds the query actually uses. */
  period: ResolvedPeriod;
  /** A specific category, or null for "any". */
  category: string | null;
  /** True when filtering to rows with no category at all. */
  uncategorised: boolean;
  /** Free-text match against vendor, description and reference. */
  query: string | null;
  /** 1-based. */
  page: number;
}

function single(params: SearchParams, key: string): string | null {
  const value = params[key];
  if (Array.isArray(value)) return value[0] ?? null;
  return typeof value === "string" ? value : null;
}

function parsePage(value: string | null): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) return 1;
  // A page number far past the end is harmless but pointless; cap the offset.
  return Math.min(parsed, 10_000);
}

export function parseExpenseFilters(params: SearchParams, today?: string): ExpenseFilters {
  const periodKey = parsePeriodKey(single(params, "period"));
  const customFrom = coerceIsoDate(single(params, "from"));
  const customTo = coerceIsoDate(single(params, "to"));
  const rawCategory = single(params, "category")?.trim() ?? "";
  const rawQuery = single(params, "q")?.trim() ?? "";

  return {
    periodKey,
    customFrom,
    customTo,
    period: resolvePeriod(periodKey, { from: customFrom, to: customTo, today }),
    category:
      rawCategory === "" || rawCategory === UNCATEGORISED_FILTER_VALUE ? null : rawCategory,
    uncategorised: rawCategory === UNCATEGORISED_FILTER_VALUE,
    query: rawQuery === "" ? null : rawQuery.slice(0, 120),
    page: parsePage(single(params, "page")),
  };
}

/** The value the category `<select>` should show for the current filters. */
export function categorySelectValue(filters: ExpenseFilters): string {
  if (filters.uncategorised) return UNCATEGORISED_FILTER_VALUE;
  return filters.category ?? "";
}

/**
 * Rebuilds the query string, dropping defaults so a plain `/expenses` link
 * stays plain. `overrides` is applied last, which is how pagination links keep
 * the current filters.
 */
export function expenseFiltersToQuery(
  filters: ExpenseFilters,
  overrides: Partial<{ page: number; period: PeriodKey; category: string; q: string }> = {},
): string {
  const params = new URLSearchParams();

  const period = overrides.period ?? filters.periodKey;
  if (period !== DEFAULT_PERIOD) params.set("period", period);
  if (period === "custom") {
    if (filters.customFrom) params.set("from", filters.customFrom);
    if (filters.customTo) params.set("to", filters.customTo);
  }

  const category =
    overrides.category ?? (filters.uncategorised ? UNCATEGORISED_FILTER_VALUE : filters.category);
  if (category) params.set("category", category);

  const query = overrides.q ?? filters.query;
  if (query) params.set("q", query);

  const page = overrides.page ?? filters.page;
  if (page > 1) params.set("page", String(page));

  const serialised = params.toString();
  return serialised === "" ? "" : `?${serialised}`;
}

/** True when anything is narrowing the list beyond the default view. */
export function hasActiveFilters(filters: ExpenseFilters): boolean {
  return (
    filters.periodKey !== DEFAULT_PERIOD ||
    filters.category !== null ||
    filters.uncategorised ||
    filters.query !== null
  );
}

export const PAGE_SIZE = EXPENSES_PAGE_SIZE;
