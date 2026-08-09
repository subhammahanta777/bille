"use client";

import * as React from "react";

import { Button } from "@/components/ui/button";
import { TextLink } from "@/components/ui/text-link";

/**
 * Route-level error boundary. Same treatment as EmptyState — parchment inside a
 * hairline {rounded.lg} frame — because a failure is a state of the surface, not
 * a new visual language. The digest is shown in {typography.fine-print} so a
 * self-hosting operator can match it to a server log line.
 */
export default function AppError({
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
      <p className="font-display text-display-md text-ink">Something went wrong</p>
      <p className="mt-xs max-w-[52ch] text-body text-ink-muted-80">
        This page could not be loaded. Nothing has been saved or sent. Try again — if it keeps
        failing, the server log will carry the matching error.
      </p>

      <div className="mt-lg flex items-center gap-sm">
        <Button onClick={reset}>Try again</Button>
        <TextLink href="/dashboard">Back to dashboard</TextLink>
      </div>

      {error.digest ? (
        <p className="mt-lg text-fine-print text-ink-muted-48">Reference {error.digest}</p>
      ) : null}
    </div>
  );
}
