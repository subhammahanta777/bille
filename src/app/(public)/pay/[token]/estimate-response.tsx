"use client";

import * as React from "react";

import { Button, Card, TextButton } from "@/components/ui";
import { respondToEstimateAction } from "@/lib/public-links/actions";
import type { DocumentStatus } from "@/lib/documents/types";

/**
 * Accept / decline for an estimate (§5). Mirrors
 * `src/components/documents/document-actions.tsx`'s own estimate buttons —
 * same `useTransition` + thrown-`Error`-becomes-message pattern — because
 * `respondToEstimateAction` throws exactly the way the internal action does.
 */
export function EstimateResponse({ token, status }: { token: string; status: DocumentStatus }) {
  const [pending, startTransition] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);

  const respond = (outcome: "accepted" | "declined") => {
    setError(null);
    startTransition(async () => {
      try {
        await respondToEstimateAction(token, outcome);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "That did not work. Try again.");
      }
    });
  };

  if (status === "accepted" || status === "declined") {
    return (
      <Card tone="parchment">
        <p className="text-body-strong text-ink">
          {status === "accepted" ? "You accepted this estimate." : "You declined this estimate."}
        </p>
      </Card>
    );
  }

  if (status !== "sent") return null;

  return (
    <Card tone="parchment">
      <p className="mb-sm text-body-strong text-ink">Would you like to go ahead with this estimate?</p>
      {error ? (
        <p role="alert" className="mb-sm text-caption-strong text-ink">
          <span aria-hidden="true">! </span>
          {error}
        </p>
      ) : null}
      <div className="flex gap-sm">
        <Button disabled={pending} onClick={() => respond("accepted")}>
          {pending ? "Working…" : "Accept estimate"}
        </Button>
        <TextButton disabled={pending} onClick={() => respond("declined")}>
          Decline
        </TextButton>
      </div>
    </Card>
  );
}
