/**
 * The fiscal year (§5 — "Tax settings should allow configuration of local tax
 * and VAT rates and the fiscal year start date").
 *
 * Pure and UTC-only: the same calendar arithmetic has to run in the tax
 * settings form (a client component previewing "your current year runs from…")
 * and on the server, and a helper that consulted the machine's timezone would
 * disagree with itself across that boundary on the day either side of the
 * boundary date.
 *
 * Dates are handled as ISO `YYYY-MM-DD` strings because that is what the
 * `date` columns store, and because a string never drifts by an hour.
 */

export const MONTH_LABELS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

/**
 * The most days the month can ever hold — February counts 29, because a fiscal
 * year starting on 29 February is legal to configure even though most years
 * will land it on the 28th.
 */
export function maxDaysInMonth(month: number): number {
  if (!Number.isInteger(month) || month < 1 || month > 12) return 0;
  return [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0;
}

/** Real day count, leap years respected. */
function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Is this month/day pair a configurable fiscal year start? */
export function isValidFiscalYearStart(month: number, day: number): boolean {
  if (!Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (month < 1 || month > 12) return false;
  return day >= 1 && day <= maxDaysInMonth(month);
}

function iso(year: number, month: number, day: number): string {
  // Clamp rather than roll over: a 29 February start in a common year is the
  // 28th, not the 1st of March.
  const safeDay = Math.min(day, daysInMonth(year, month));
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(
    safeDay,
  ).padStart(2, "0")}`;
}

export interface FiscalYearRange {
  /** Inclusive first day, `YYYY-MM-DD`. */
  startDate: string;
  /** Inclusive last day, `YYYY-MM-DD`. */
  endDate: string;
  /** The calendar year the range opens in — how the year is usually named. */
  startYear: number;
}

/**
 * The fiscal year containing `on`.
 *
 * A 6 April start means 2026-04-06 → 2027-04-05; asking on 2026-01-31 gives the
 * year that opened in 2025, which is the one the books are still in.
 */
export function fiscalYearFor(
  startMonth: number,
  startDay: number,
  on: Date = new Date(),
): FiscalYearRange {
  const month = isValidFiscalYearStart(startMonth, startDay) ? startMonth : 1;
  const day = isValidFiscalYearStart(startMonth, startDay) ? startDay : 1;

  const year = on.getUTCFullYear();
  const thisYearStart = iso(year, month, day);
  const onIso = iso(year, on.getUTCMonth() + 1, on.getUTCDate());

  const startYear = onIso >= thisYearStart ? year : year - 1;
  const startDate = iso(startYear, month, day);

  // The last day is one day before the next year's start, which handles the
  // 29 February case without any special pleading.
  const nextStart = new Date(`${iso(startYear + 1, month, day)}T00:00:00.000Z`);
  nextStart.setUTCDate(nextStart.getUTCDate() - 1);
  const endDate = nextStart.toISOString().slice(0, 10);

  return { startDate, endDate, startYear };
}

/** "6 April 2026 – 5 April 2027", for the settings screen. */
export function formatFiscalYearRange(range: FiscalYearRange, locale = "en-GB"): string {
  const format = (value: string) =>
    new Intl.DateTimeFormat(locale, {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(`${value}T00:00:00.000Z`));

  return `${format(range.startDate)} – ${format(range.endDate)}`;
}

/** "6 April", the way the start date reads in prose. */
export function formatFiscalYearStart(month: number, day: number): string {
  if (!isValidFiscalYearStart(month, day)) return "—";
  return `${day} ${MONTH_LABELS[month - 1]}`;
}
