import { format, type Money } from "@/lib/money/money";
import type { MonthlyRevenueRow } from "@/lib/reports/queries";

/**
 * Revenue over time (§4.1 — "Visual summaries such as revenue over time and
 * paid-versus-unpaid ratios would improve usability").
 *
 * DESIGN DECISION — why the bars are not coloured.
 * Action Blue is the only accent in the system and it means "click me"; a chart
 * is not interactive, so colouring it blue would spend the product's one accent
 * on decoration. The chart therefore uses the same ink ladder that `StatusPill`
 * uses for status: the full bar is the parchment surface (invoiced) and the
 * filled portion is ink (received). Paid-versus-unpaid reads as fill, which is
 * the ratio the requirement asks for, without inventing a palette.
 *
 * Plain `div`s rather than SVG or a charting library: twelve bars need no
 * scales, no axes and no 60kB dependency, and the heights are percentages of the
 * tallest month computed as integers — not money arithmetic, so the money engine
 * is not involved beyond formatting the labels.
 */
/** Tallest bar, in pixels, and the strip beneath it that holds the month label. */
const CHART_HEIGHT = 160;
const LABEL_HEIGHT = 24;

export function RevenueBars({
  rows,
  currency,
}: {
  rows: readonly MonthlyRevenueRow[];
  currency: string;
}) {
  if (rows.length === 0) {
    return (
      <p className="text-body text-ink-muted-80">
        Nothing has been invoiced in this period yet.
      </p>
    );
  }

  const peak = rows.reduce((highest, row) => Math.max(highest, row.invoiced.amount), 0);

  return (
    <div>
      {/*
        Bar heights are pixels, not percentages. A percentage height resolves
        against the parent's *height*, and a flex item that is sized by its
        content has none to resolve against — the bars come out zero-high and
        the chart renders as a row of labels under empty space. The track is a
        fixed CHART_HEIGHT box, so the fill inside it can go back to a
        percentage.
      */}
      <ul className="flex items-end gap-xs" style={{ height: CHART_HEIGHT + LABEL_HEIGHT }}>
        {rows.map((row) => {
          const height =
            peak === 0 ? 0 : Math.round((row.invoiced.amount / peak) * CHART_HEIGHT);
          const paidShare =
            row.invoiced.amount === 0
              ? 0
              : Math.round((row.paid.amount / row.invoiced.amount) * 100);

          return (
            <li
              key={row.month}
              className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-xs"
            >
              <div
                className="relative w-full rounded-xs bg-canvas-parchment"
                style={{ height: `${Math.max(height, 2)}px` }}
                title={`${row.label}: ${format(row.invoiced)} invoiced, ${format(row.paid)} received`}
              >
                <span
                  className="absolute inset-x-0 bottom-0 rounded-xs bg-ink"
                  style={{ height: `${paidShare}%` }}
                  aria-hidden="true"
                />
              </div>
              <span className="truncate text-fine-print text-ink-muted-48">{row.label}</span>
            </li>
          );
        })}
      </ul>

      <div className="mt-md flex flex-wrap items-center gap-md text-caption text-ink-muted-80">
        <span className="flex items-center gap-xs">
          <span aria-hidden="true" className="size-[10px] rounded-xs bg-ink" />
          Received
        </span>
        <span className="flex items-center gap-xs">
          <span
            aria-hidden="true"
            className="size-[10px] rounded-xs border border-hairline bg-canvas-parchment"
          />
          Invoiced
        </span>
        <span className="text-ink-muted-48">All figures in {currency}</span>
      </div>

      {/* The same numbers as text, because a bar chart is not an accessible table. */}
      <table className="sr-only">
        <caption>Revenue by month in {currency}</caption>
        <thead>
          <tr>
            <th scope="col">Month</th>
            <th scope="col">Invoiced</th>
            <th scope="col">Received</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.month}>
              <th scope="row">{row.label}</th>
              <td>{formatMoney(row.invoiced)}</td>
              <td>{formatMoney(row.paid)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function formatMoney(value: Money): string {
  return format(value);
}
