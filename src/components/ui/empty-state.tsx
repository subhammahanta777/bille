import * as React from "react";

import { cn } from "./cn";

/**
 * The "nothing here yet" surface. Parchment inside a hairline {rounded.lg}
 * frame — the surface change carries it, so there is no illustration slot to
 * fill with decoration and no shadow.
 */
export interface EmptyStateProps {
  title: React.ReactNode;
  description?: React.ReactNode;
  /** Primary (and optionally secondary) call to action. */
  action?: React.ReactNode;
  /** Optional glyph, rendered above the title in {colors.ink-muted-48}. */
  glyph?: React.ReactNode;
  className?: string;
}

export function EmptyState({ title, description, action, glyph, className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center rounded-lg border border-hairline bg-canvas-parchment px-lg py-xxl text-center",
        className,
      )}
    >
      {glyph ? (
        <div className="mb-md text-ink-muted-48" aria-hidden="true">
          {glyph}
        </div>
      ) : null}
      <p className="font-display text-tagline text-ink">{title}</p>
      {description ? (
        <p className="mt-xs max-w-[46ch] text-body text-ink-muted-80">{description}</p>
      ) : null}
      {action ? <div className="mt-lg flex items-center gap-sm">{action}</div> : null}
    </div>
  );
}
