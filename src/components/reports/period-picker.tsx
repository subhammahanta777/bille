import Link from "next/link";

import { Badge } from "@/components/ui";

/**
 * The time-period filter §4.1 asks for ("filtering by time period (such as the
 * current year)").
 *
 * Plain links rather than a client-side control: each option is a distinct URL,
 * which makes the current period bookmarkable, shareable and visible in the
 * address bar, and needs no JavaScript at all.
 */
export interface PeriodPickerProps {
  basePath: string;
  /** The `?period=` value currently in force. */
  current: string;
  /** Years the ledger actually spans. */
  years: readonly number[];
}

export function PeriodPicker({ basePath, current, years }: PeriodPickerProps) {
  const options = [
    { key: "quarter", label: "This quarter" },
    ...years.slice(0, 4).map((year) => ({ key: String(year), label: String(year) })),
    { key: "all", label: "All time" },
  ];

  return (
    <nav aria-label="Time period" className="flex flex-wrap items-center gap-xs">
      {options.map((option) => {
        const selected = option.key === current;
        return (
          <Link
            key={option.key}
            href={`${basePath}?period=${option.key}`}
            aria-current={selected ? "page" : undefined}
            className="rounded-pill focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
          >
            <Badge tone={selected ? "accent" : "neutral"}>{option.label}</Badge>
          </Link>
        );
      })}
    </nav>
  );
}
