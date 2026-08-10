"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";

import { Button, TextLink } from "@/components/ui";

/** The `{status, message, fieldErrors}` shape every action in this wizard returns. */
export interface StepFormState {
  status: "idle" | "error" | "success";
  message?: string;
  fieldErrors?: Record<string, string>;
  values?: { name?: string; email?: string };
}

/**
 * One wizard step: a form bound to a Server Action, advancing to the next
 * step on success.
 *
 * Every step in `/setup` reuses an action that already exists elsewhere in
 * the app (`@/lib/settings/actions`, `@/lib/brand/actions`) — this component
 * is the only thing genuinely new per step, so it carries the one behaviour
 * every one of them needs: render the shared error banner, submit through
 * `useActionState`, and move to `nextHref` the moment the action reports
 * success. `router.refresh()` follows the push so a step that changed the
 * session (only step 1 does) is reflected immediately rather than serving a
 * stale Router Cache entry.
 */
export function StepForm({
  action,
  initialState,
  nextHref,
  submitLabel = "Continue",
  skipHref,
  children,
}: {
  action: (prev: StepFormState, formData: FormData) => Promise<StepFormState>;
  initialState: StepFormState;
  nextHref: string;
  submitLabel?: string;
  /** Rendered as a secondary "skip for now" link, when a step is optional. */
  skipHref?: string;
  children: React.ReactNode | ((state: StepFormState) => React.ReactNode);
}) {
  const [state, formAction, pending] = useActionState<StepFormState, FormData>(action, initialState);
  const router = useRouter();

  useEffect(() => {
    if (state.status === "success") {
      router.push(nextHref);
      router.refresh();
    }
    // Only re-run when the action reports a fresh success — `router` and
    // `nextHref` are stable for the life of one step.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.status]);

  return (
    <form action={formAction} className="flex flex-col gap-md" noValidate>
      {state.status === "error" && state.message ? (
        <p
          role="alert"
          className="rounded-sm border border-ink bg-canvas-parchment px-sm py-xs text-caption-strong text-ink"
        >
          <span aria-hidden="true">! </span>
          {state.message}
        </p>
      ) : null}

      {typeof children === "function" ? children(state) : children}

      <div className="mt-xs flex items-center justify-between gap-md">
        {skipHref ? (
          <TextLink href={skipHref}>Skip for now</TextLink>
        ) : (
          <span />
        )}
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : submitLabel}
        </Button>
      </div>
    </form>
  );
}
