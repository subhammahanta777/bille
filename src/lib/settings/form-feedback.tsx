"use client";

/**
 * The two pieces of chrome every settings form repeats: the result banner and
 * the save row.
 *
 * They live in `lib/settings` rather than beside one of the four screens because
 * all four need them and none of them owns the others. Keeping them here also
 * keeps the error treatment identical across the area — a settings page that
 * reported failure differently from its neighbour would be a bug people learn
 * to distrust rather than read.
 *
 * The error styling follows the ink-escalation rule the primitives document:
 * there is no semantic red in this system, so failure is a heavier border and a
 * leading mark, never colour alone.
 */

import { Button } from "@/components/ui";

import type { SettingsFormState } from "./schema";

export function SettingsBanner({ state }: { state: SettingsFormState }) {
  if (!state.message) return null;

  return (
    <p
      role="status"
      aria-live="polite"
      className={`rounded-sm border bg-canvas-parchment px-sm py-xs text-caption-strong text-ink ${
        state.status === "error" ? "border-ink" : "border-hairline"
      }`}
    >
      {state.status === "error" ? <span aria-hidden="true">! </span> : null}
      {state.message}
    </p>
  );
}

export interface SaveRowProps {
  canEdit: boolean;
  pending: boolean;
  label: string;
  /** Shown in place of the button when the signed-in user may not save. */
  deniedMessage: string;
}

/**
 * A form the user may not submit renders its controls disabled and says why,
 * rather than hiding the section. Knowing the bank details exist and belong to
 * the owner is more useful than a page with a hole in it — and the action
 * re-checks regardless, so this is presentation, not protection.
 */
export function SaveRow({ canEdit, pending, label, deniedMessage }: SaveRowProps) {
  if (!canEdit) {
    return <p className="text-caption text-ink-muted-48">{deniedMessage}</p>;
  }

  return (
    <div>
      <Button type="submit" size="compact" disabled={pending}>
        {pending ? "Saving…" : label}
      </Button>
    </div>
  );
}
