import * as React from "react";
import Link from "next/link";

import { MoneyText } from "@/components/ui";
import type { Money } from "@/lib/money/money";

/**
 * A headline figure on the dashboard (§4.1).
 *
 * Deliberately not a "card with a shadow": the system has exactly one shadow and
 * it belongs to imagery, so the tile is a hairline frame on parchment and the
 * emphasis comes from the type ladder. The figure is {typography.display-md},
 * the label {typography.caption} in {colors.ink-muted-80}, and the amount is
 * rendered by `MoneyText` so the digits are tabular and the formatting goes
 * through the money engine.
 */
export interface StatTileProps {
  label: string;
  value: Money;
  /** One line under the figure — a count, a comparison, a caveat. */
  detail?: React.ReactNode;
  /** Draws the tile on the parchment surface, for the figure that matters most. */
  emphasis?: boolean;
  /**
   * Where the rows behind this figure live.
   *
   * A summary that cannot be opened is a dead end: the reader believes the
   * number, or they do not, and the page offers no way to find out which. When
   * set, the whole tile becomes the link — a figure is a large, obvious target
   * and splitting it into "number here, small link there" only adds a second
   * thing to aim at.
   */
  href?: string;
  /** What the link says it opens. Required with `href` so the name is never just the figure. */
  hrefLabel?: string;
}

export function StatTile({ label, value, detail, emphasis = false, href, hrefLabel }: StatTileProps) {
  const frame = `flex flex-col gap-xxs rounded-lg border border-hairline px-md py-md ${
    emphasis ? "bg-canvas-parchment" : "bg-canvas"
  }`;

  const body = (
    <>
      <span className="text-caption text-ink-muted-80">{label}</span>
      <MoneyText value={value} emphasis="display" />
      {detail ? <span className="text-caption text-ink-muted-48">{detail}</span> : null}
      {href ? (
        <span className="mt-xxs text-caption text-action">{hrefLabel} →</span>
      ) : null}
    </>
  );

  if (!href) return <div className={frame}>{body}</div>;

  return (
    <Link
      href={href}
      // The accessible name is the label and the destination, not the amount —
      // "£4,800, link" tells a screen-reader user nothing about where it goes.
      aria-label={`${label}: ${hrefLabel}`}
      className={`${frame} transition-colors hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus`}
    >
      {body}
    </Link>
  );
}

/** The same tile shape for a plain count rather than an amount. */
export function CountTile({
  label,
  value,
  detail,
}: {
  label: string;
  value: number;
  detail?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-xxs rounded-lg border border-hairline bg-canvas px-md py-md">
      <span className="text-caption text-ink-muted-80">{label}</span>
      <span className="font-display text-display-md tabular-nums text-ink">{value}</span>
      {detail ? <span className="text-caption text-ink-muted-48">{detail}</span> : null}
    </div>
  );
}
