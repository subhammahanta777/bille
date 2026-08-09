/**
 * Schedule arithmetic for recurring invoices (§4.3). Pure — no database — so the
 * "next run" rule is testable and shared by the generator and the list view.
 */

import type { RecurringInterval } from "@/db/schema";

export type { RecurringInterval };

export const RECURRING_INTERVALS: readonly RecurringInterval[] = [
  "weekly",
  "monthly",
  "quarterly",
  "yearly",
];

export const RECURRING_INTERVAL_LABELS: Record<RecurringInterval, string> = {
  weekly: "Weekly",
  monthly: "Monthly",
  quarterly: "Quarterly",
  yearly: "Yearly",
};

/** "Every 2 months", "Monthly", "Every 3 weeks". */
export function describeSchedule(interval: RecurringInterval, count: number): string {
  if (count <= 1) return RECURRING_INTERVAL_LABELS[interval];
  const noun =
    interval === "weekly"
      ? "weeks"
      : interval === "monthly"
        ? "months"
        : interval === "quarterly"
          ? "quarters"
          : "years";
  return `Every ${count} ${noun}`;
}

/**
 * The date `count` intervals after `iso`.
 *
 * Month arithmetic clamps rather than overflowing: a definition that bills on
 * the 31st runs on the 28th in February and stays on the 31st thereafter,
 * because `setUTCMonth` would otherwise roll 31 February forward into March and
 * quietly move the whole schedule.
 */
export function advance(iso: string, interval: RecurringInterval, count: number): string {
  const steps = Math.max(count, 1);
  const date = new Date(`${iso}T00:00:00Z`);

  if (interval === "weekly") {
    date.setUTCDate(date.getUTCDate() + 7 * steps);
    return date.toISOString().slice(0, 10);
  }

  const months = interval === "monthly" ? steps : interval === "quarterly" ? 3 * steps : 12 * steps;
  const day = date.getUTCDate();
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1));
  const daysInTargetMonth = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(day, daysInTargetMonth));

  return target.toISOString().slice(0, 10);
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

/**
 * Has this definition finished? Either it has passed its end date or it has
 * produced every occurrence it was allowed to.
 */
export function hasFinished(input: {
  endDate: string | null;
  maxOccurrences: number | null;
  occurrencesGenerated: number;
  nextRunDate: string;
}): boolean {
  if (input.endDate && input.nextRunDate > input.endDate) return true;
  if (input.maxOccurrences !== null && input.occurrencesGenerated >= input.maxOccurrences) {
    return true;
  }
  return false;
}
