"use client";

import * as React from "react";

import { Button, TextLink } from "@/components/ui";

/**
 * Error boundary for the client directory.
 *
 * Same parchment-inside-a-hairline treatment as `EmptyState`, because a failure
 * is a state of this surface rather than a new visual language. A denial from
 * the RBAC guard lands here too — `AuthorizationError`'s message is written to
 * be read by a person, so it is shown as-is.
 */
export default function ClientsError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  React.useEffect(() => {
    console.error(error);
  }, [error]);

  const denied = error.name === "AuthorizationError";

  return (
    <div className="flex flex-col items-center rounded-lg border border-hairline bg-canvas-parchment px-lg py-xxl text-center">
      <p className="font-display text-display-md text-ink">
        {denied ? "Not allowed" : "The client directory could not be loaded"}
      </p>
      <p className="mt-xs max-w-[52ch] text-body text-ink-muted-80">
        {denied
          ? error.message
          : "Nothing has been changed. Try again — if it keeps failing, the server log will carry the matching error."}
      </p>

      <div className="mt-lg flex items-center gap-sm">
        {denied ? null : <Button onClick={reset}>Try again</Button>}
        <TextLink href="/clients">Back to clients</TextLink>
      </div>

      {error.digest ? (
        <p className="mt-lg text-fine-print text-ink-muted-48">Reference {error.digest}</p>
      ) : null}
    </div>
  );
}
