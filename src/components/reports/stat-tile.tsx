import * as React from "react";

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
}

export function StatTile({ label, value, detail, emphasis = false }: StatTileProps) {
  return (
    <div
      className={`flex flex-col gap-xxs rounded-lg border border-hairline px-md py-md ${
        emphasis ? "bg-canvas-parchment" : "bg-canvas"
      }`}
    >
      <span className="text-caption text-ink-muted-80">{label}</span>
      <MoneyText value={value} emphasis="display" />
      {detail ? <span className="text-caption text-ink-muted-48">{detail}</span> : null}
    </div>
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
