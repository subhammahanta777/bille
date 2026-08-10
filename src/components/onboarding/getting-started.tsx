import { ButtonLink, Card, TextLink } from "@/components/ui";

import type { OnboardingStatus } from "@/lib/onboarding/status";

/**
 * The "getting started" checklist a new account sees on its dashboard.
 *
 * It renders nothing once every step is genuinely done — and because each step
 * is computed from real rows (see `getOnboardingStatus`), "done" means the
 * client exists, the invoice was issued. So this disappears the moment the
 * account is activated and never needs a dismiss button: an established
 * business, or the real owner grandfathered in with data already there, simply
 * never sees it.
 *
 * The next undone step carries the only filled button, so there is one obvious
 * thing to do next; finished steps quiet down to a check, and later undone
 * steps stay as plain links so the whole path is visible without competing for
 * the click.
 */
export function GettingStarted({ status }: { status: OnboardingStatus }) {
  if (status.allDone) return null;

  const nextKey = status.steps.find((step) => !step.done)?.key;

  return (
    <Card className="mb-lg">
      <div className="flex flex-wrap items-baseline justify-between gap-sm">
        <h2 className="font-display text-tagline text-ink">Get set up</h2>
        <span className="text-caption tabular-nums text-ink-muted-48">
          {status.completed} of {status.total} done
        </span>
      </div>

      <ol className="mt-md flex flex-col gap-sm">
        {status.steps.map((step) => (
          <li
            key={step.key}
            className="flex flex-wrap items-center justify-between gap-sm border-b border-hairline pb-sm last:border-b-0 last:pb-0"
          >
            <div className="flex items-start gap-sm">
              <span
                aria-hidden="true"
                className={
                  step.done
                    ? "mt-[2px] flex h-5 w-5 items-center justify-center rounded-pill bg-ink text-caption text-on-dark"
                    : "mt-[2px] flex h-5 w-5 items-center justify-center rounded-pill border border-hairline text-caption text-ink-muted-48"
                }
              >
                {step.done ? "✓" : ""}
              </span>
              <div>
                <p
                  className={
                    step.done ? "text-body text-ink-muted-48" : "text-body-strong text-ink"
                  }
                >
                  {step.label}
                </p>
                {step.done ? null : (
                  <p className="text-caption text-ink-muted-80">{step.description}</p>
                )}
              </div>
            </div>

            {step.done ? (
              <span className="text-caption text-ink-muted-48">Done</span>
            ) : step.key === nextKey ? (
              <ButtonLink href={step.href} size="compact">
                {step.cta}
              </ButtonLink>
            ) : (
              <TextLink href={step.href} className="text-caption">
                {step.cta} →
              </TextLink>
            )}
          </li>
        ))}
      </ol>
    </Card>
  );
}
