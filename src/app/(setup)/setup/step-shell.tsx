import type { ReactNode } from "react";

/*
 * Only the steps that configure something.
 *
 * "Numbering" and "Branding" used to sit here and neither could be completed.
 * Numbering was a read-only preview — its own page said "numbering needs no
 * setup at all", because every type already falls back to a sensible scheme —
 * and Branding offered a single theme already marked in use, plus a logo
 * upload that is optional and available later anyway. Two steps whose only
 * possible action was "Continue".
 *
 * Both remain reachable where they belong: Settings -> Numbering, and the
 * dashboard's own "Add your logo" task, which links to Settings -> Branding.
 * That also draws the line the setup checklist was blurring — this wizard is
 * required account configuration, the dashboard list is recommended first
 * tasks.
 */
const STEPS = ["Business", "Currency", "Tax"] as const;

/** The chrome every step-2-and-later page shares: a progress trail and a title. */
export function StepShell({
  step,
  title,
  description,
  children,
}: {
  step: number;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-lg">
      <ol className="flex flex-wrap items-center gap-xs text-caption text-ink-muted-48">
        {STEPS.map((label, index) => {
          const position = index + 1;
          const active = position === step;
          const done = position < step;
          return (
            <li
              key={label}
              className={
                active
                  ? "text-caption-strong text-ink"
                  : done
                    ? "text-ink-muted-80"
                    : "text-ink-muted-48"
              }
            >
              {label}
              {position < STEPS.length ? <span aria-hidden="true" className="ml-xs">·</span> : null}
            </li>
          );
        })}
      </ol>

      <div>
        <h2 className="font-display text-body-strong text-ink">{title}</h2>
        {description ? <p className="mt-xxs text-caption text-ink-muted-80">{description}</p> : null}
      </div>

      {children}
    </div>
  );
}
