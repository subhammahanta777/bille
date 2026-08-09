"use client";

import * as React from "react";

import { Button, TextLink } from "@/components/ui";

/**
 * Error boundary for the expenses section.
 *
 * Same treatment as `EmptyState` — parchment inside a hairline {rounded.lg}
 * frame — because a failure is a state of the surface, not a new visual
 * language. Nothing here reports what the caller was denied or what a record
 * contained; the digest is the handle for the server log.
 */
export default function ExpensesError({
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
      <p className="font-display text-display-md text-ink">Expenses could not be loaded</p>
      <p className="mt-xs max-w-[52ch] text-body text-ink-muted-80">
        Nothing has been saved or deleted. Try again — if it keeps failing, the server log
        will carry the matching error.
      </p>

      <div className="mt-lg flex items-center gap-sm">
        <Button onClick={reset}>Try again</Button>
        <TextLink href="/expenses">Back to expenses</TextLink>
      </div>

      {error.digest ? (
        <p className="mt-lg text-fine-print text-ink-muted-48">Reference {error.digest}</p>
      ) : null}
    </div>
  );
}
