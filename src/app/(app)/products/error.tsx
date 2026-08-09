"use client";

import * as React from "react";

import { Button, ButtonLink, TextLink } from "@/components/ui";

/**
 * Error boundary for the product surfaces.
 *
 * Same parchment-inside-a-hairline treatment as `EmptyState` and the app-level
 * boundary, because a failure is a state of the surface and not a new visual
 * language — the system has no semantic red to reach for and adding one would
 * break the single-accent rule.
 *
 * A refused mutation is the likeliest cause here (an accountant hitting a stale
 * link), so the copy names that possibility rather than only offering "retry".
 */
export default function ProductsError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  React.useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="flex flex-col items-center rounded-lg border border-hairline bg-canvas-parchment px-lg py-xxl text-center">
      <p className="font-display text-display-md text-ink">The catalogue could not be loaded</p>
      <p className="mt-xs max-w-[54ch] text-body text-ink-muted-80">
        Nothing has been changed. This is usually either a database that is not reachable, or an
        action your account is not permitted to take.
      </p>

      <div className="mt-lg flex flex-wrap items-center justify-center gap-sm">
        <Button onClick={reset}>Try again</Button>
        <ButtonLink href="/products" variant="secondary">
          Back to the catalogue
        </ButtonLink>
        <TextLink href="/dashboard">Dashboard</TextLink>
      </div>

      {error.digest ? (
        <p className="mt-lg text-fine-print text-ink-muted-48">Reference {error.digest}</p>
      ) : null}
    </div>
  );
}
