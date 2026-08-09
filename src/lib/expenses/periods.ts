/**
 * Reporting periods for the expense list and the totals helper.
 *
 * Pure calendar arithmetic on `YYYY-MM-DD` strings — no `Date` ever escapes
 * this module. `expenses.expense_date` is a Postgres `date`, i.e. a calendar
 * date with no instant attached, so turning it into a local `Date` and back is
 * exactly how a 23:00 expense ends up filed on the wrong day.
 *
 * All arithmetic goes through `Date.UTC`, which normalises out-of-range parts
 * for free: month 12 rolls into January, and day 0 lands on the last day of the
 * previous month. That is what makes `endOfMonth` a one-liner below.
 */

export const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export type PeriodKey =
  | "this_month"
  | "last_month"
  | "this_quarter"
  | "last_quarter"
  | "this_year"
  | "last_year"
  | "last_12_months"
  | "all"
  | "custom";

export interface PeriodOption {
  value: PeriodKey;
  label: string;
}

export const PERIOD_OPTIONS: readonly PeriodOption[] = [
  { value: "this_month", label: "This month" },
  { value: "last_month", label: "Last month" },
  { value: "this_quarter", label: "This quarter" },
  { value: "last_quarter", label: "Last quarter" },
  { value: "this_year", label: "This year" },
  { value: "last_year", label: "Last year" },
  { value: "last_12_months", label: "Last 12 months" },
  { value: "all", label: "All time" },
  { value: "custom", label: "Custom range" },
];

const PERIOD_KEYS = new Set<string>(PERIOD_OPTIONS.map((option) => option.value));

/** The list view's default: the current calendar year. */
export const DEFAULT_PERIOD: PeriodKey = "this_year";

export interface ResolvedPeriod {
  key: PeriodKey;
  label: string;
  /** Inclusive lower bound, or null for an open start. */
  from: string | null;
  /** Inclusive upper bound, or null for an open end. */
  to: string | null;
}

export interface ResolvePeriodOptions {
  from?: string | null;
  to?: string | null;
  /** "Today" as a calendar date. Injected so the presets are testable. */
  today?: string;
}

/* -------------------------------------------------------------------------- */
/* Primitives                                                                 */
/* -------------------------------------------------------------------------- */

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !ISO_DATE_PATTERN.test(value)) return false;
  // Rejects 2026-02-30: Date.UTC normalises it, so a round trip catches it.
  const [year, month, day] = value.split("-").map(Number) as [number, number, number];
  return isoDate(year, month - 1, day) === value;
}

/** Builds a calendar date from possibly out-of-range parts (see module note). */
export function isoDate(year: number, monthIndex: number, day: number): string {
  return new Date(Date.UTC(year, monthIndex, day)).toISOString().slice(0, 10);
}

/**
 * Today as a calendar date, in UTC.
 *
 * UTC rather than the server's local zone, matching `src/db/seed.ts` and the
 * `mode: "string"` date columns: one convention everywhere beats two that
 * disagree for an hour either side of midnight.
 */
export function todayIso(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function partsOf(date: string): [number, number, number] {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  return [year, month - 1, day];
}

export function startOfMonth(date: string): string {
  const [year, monthIndex] = partsOf(date);
  return isoDate(year, monthIndex, 1);
}

export function endOfMonth(date: string): string {
  const [year, monthIndex] = partsOf(date);
  return isoDate(year, monthIndex + 1, 0);
}

/** Adds (or subtracts) whole months, clamping to the end of the target month. */
export function addMonths(date: string, months: number): string {
  const [year, monthIndex, day] = partsOf(date);
  const lastDay = Number(isoDate(year, monthIndex + months + 1, 0).slice(8));
  return isoDate(year, monthIndex + months, Math.min(day, lastDay));
}

/** Normalises a user-supplied date, returning null when it is not a real one. */
export function coerceIsoDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return isIsoDate(trimmed) ? trimmed : null;
}

/* -------------------------------------------------------------------------- */
/* Resolution                                                                 */
/* -------------------------------------------------------------------------- */

export function parsePeriodKey(value: unknown): PeriodKey {
  return typeof value === "string" && PERIOD_KEYS.has(value) ? (value as PeriodKey) : DEFAULT_PERIOD;
}

export function periodLabel(key: PeriodKey): string {
  return PERIOD_OPTIONS.find((option) => option.value === key)?.label ?? "This year";
}

/**
 * Turns a period key into an inclusive `[from, to]` pair of calendar dates.
 *
 * `custom` takes whatever bounds it was given: either may be omitted for an
 * open-ended range, and a reversed pair is swapped rather than rejected —
 * someone typing the two dates in the wrong order meant the range between them.
 */
export function resolvePeriod(
  key: PeriodKey,
  options: ResolvePeriodOptions = {},
): ResolvedPeriod {
  const today = options.today && isIsoDate(options.today) ? options.today : todayIso();
  const [year, monthIndex] = partsOf(today);
  const quarterStartMonth = Math.floor(monthIndex / 3) * 3;
  const label = periodLabel(key);

  switch (key) {
    case "this_month":
      return { key, label, from: startOfMonth(today), to: endOfMonth(today) };

    case "last_month": {
      const inLastMonth = addMonths(startOfMonth(today), -1);
      return { key, label, from: inLastMonth, to: endOfMonth(inLastMonth) };
    }

    case "this_quarter":
      return {
        key,
        label,
        from: isoDate(year, quarterStartMonth, 1),
        to: isoDate(year, quarterStartMonth + 3, 0),
      };

    case "last_quarter":
      return {
        key,
        label,
        from: isoDate(year, quarterStartMonth - 3, 1),
        to: isoDate(year, quarterStartMonth, 0),
      };

    case "this_year":
      return { key, label, from: isoDate(year, 0, 1), to: isoDate(year, 11, 31) };

    case "last_year":
      return { key, label, from: isoDate(year - 1, 0, 1), to: isoDate(year - 1, 11, 31) };

    case "last_12_months":
      return {
        key,
        label,
        from: addMonths(startOfMonth(today), -11),
        to: endOfMonth(today),
      };

    case "all":
      return { key, label, from: null, to: null };

    case "custom": {
      const from = coerceIsoDate(options.from);
      const to = coerceIsoDate(options.to);
      if (from && to && from > to) return { key, label, from: to, to: from };
      return { key, label, from, to };
    }
  }
}

/** Human-readable range, e.g. "1 Jan 2026 – 31 Mar 2026". */
export function describePeriod(period: ResolvedPeriod, locale = "en-GB"): string {
  if (!period.from && !period.to) return "All time";
  if (period.from && !period.to) return `From ${formatIsoDate(period.from, locale)}`;
  if (!period.from && period.to) return `Up to ${formatIsoDate(period.to, locale)}`;
  return `${formatIsoDate(period.from as string, locale)} – ${formatIsoDate(period.to as string, locale)}`;
}

/**
 * Formats a calendar date for display. `Date.UTC` plus `timeZone: "UTC"` keeps
 * the rendered day identical to the stored one in every server timezone.
 */
export function formatIsoDate(date: string, locale = "en-GB"): string {
  if (!isIsoDate(date)) return date;
  const [year, monthIndex, day] = partsOf(date);
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, monthIndex, day)));
}
