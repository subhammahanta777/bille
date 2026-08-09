import * as React from "react";

import { cn } from "./cn";

/**
 * The standard top of every application surface: {typography.display-md} title,
 * an optional {typography.lead} subtitle, and a right-aligned action slot.
 *
 * Spacing is tightened relative to the marketing tiles (no 80px band) because
 * these sit above dense data — the type ladder and colour discipline are the
 * parts that carry over, not the whitespace.
 */
export interface PageHeaderProps {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  /** Right-aligned actions — typically a primary Button or ButtonLink. */
  action?: React.ReactNode;
  /** Breadcrumb / back-link slot rendered above the title. */
  eyebrow?: React.ReactNode;
  className?: string;
  children?: React.ReactNode;
}

export function PageHeader({
  title,
  subtitle,
  action,
  eyebrow,
  className,
  children,
}: PageHeaderProps) {
  return (
    <header className={cn("mb-lg", className)}>
      {eyebrow ? <div className="mb-xs text-caption text-ink-muted-80">{eyebrow}</div> : null}
      <div className="flex flex-col gap-md md:flex-row md:items-end md:justify-between">
        <div className="min-w-0">
          <h1 className="font-display text-display-md text-ink">{title}</h1>
          {subtitle ? <p className="mt-xs text-lead text-ink-muted-80">{subtitle}</p> : null}
        </div>
        {action ? (
          <div className="flex shrink-0 items-center gap-sm md:justify-end">{action}</div>
        ) : null}
      </div>
      {children}
    </header>
  );
}
