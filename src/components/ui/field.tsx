"use client";

import * as React from "react";

import { cn } from "./cn";

/**
 * Shared label / hint / error scaffolding for every form control.
 *
 * DESIGN-EXTENSION — validation states.
 * DESIGN-apple.md "Known Gaps" says form validation and error states were never
 * surfaced on the analysed pages, and the system has no semantic red (adding one
 * would break the "no second accent colour" rule). So error is expressed the way
 * the rest of the system expresses emphasis: an ink-weight escalation.
 *
 *   resting  → 1px {colors.hairline} border, hint in {colors.ink-muted-48}
 *   error    → 1px {colors.ink} border (the control gets visually heavier) plus
 *              a {typography.caption-strong} message in {colors.ink} prefixed
 *              with a "!" glyph, and `aria-invalid` on the control
 *
 * This is deliberately not colour-only, which is also the accessible choice.
 */

export interface FieldSlots {
  label?: React.ReactNode;
  /** Helper copy shown below the control when there is no error. */
  hint?: React.ReactNode;
  /** When set, the control renders its error treatment and this message shows. */
  error?: React.ReactNode;
}

export interface FieldProps extends FieldSlots {
  htmlFor: string;
  required?: boolean;
  /** ids to point `aria-describedby` at. */
  hintId: string;
  errorId: string;
  className?: string;
  children: React.ReactNode;
}

export function Field({
  label,
  hint,
  error,
  htmlFor,
  required = false,
  hintId,
  errorId,
  className,
  children,
}: FieldProps) {
  return (
    <div className={cn("flex flex-col gap-xxs", className)}>
      {label ? (
        <label htmlFor={htmlFor} className="text-caption-strong text-ink">
          {label}
          {required ? (
            <span className="text-ink-muted-48" aria-hidden="true">
              {" "}
              *
            </span>
          ) : null}
        </label>
      ) : null}
      {children}
      {error ? (
        <p id={errorId} className="text-caption-strong text-ink">
          <span aria-hidden="true">! </span>
          {error}
        </p>
      ) : hint ? (
        <p id={hintId} className="text-caption text-ink-muted-48">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/**
 * The control surface shared by Input, Textarea and Select.
 * `search` is the pill variant from {component.search-input}; `field` is the
 * {rounded.sm} working-form variant.
 */
export type ControlVariant = "field" | "search";

export function controlClasses(
  variant: ControlVariant,
  invalid: boolean,
  className?: string,
): string {
  return cn(
    "w-full bg-canvas font-text text-body text-ink placeholder:text-ink-muted-48",
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus",
    "disabled:cursor-not-allowed disabled:bg-canvas-parchment disabled:text-ink-muted-48",
    variant === "search"
      ? "h-11 rounded-pill px-[20px] py-[12px]"
      : "rounded-sm px-sm py-[9px]",
    invalid ? "border border-ink" : "border border-hairline",
    className,
  );
}

/** Builds the aria-describedby value for a control. */
export function describedBy(
  hasHint: boolean,
  hasError: boolean,
  hintId: string,
  errorId: string,
): string | undefined {
  if (hasError) return errorId;
  if (hasHint) return hintId;
  return undefined;
}
