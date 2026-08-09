import type { ReactNode } from "react";

const STEPS = ["Business", "Currency", "Tax", "Numbering", "Branding"] as const;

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
