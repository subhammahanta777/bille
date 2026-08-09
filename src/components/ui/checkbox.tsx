"use client";

import * as React from "react";

import { cn } from "./cn";

/**
 * Native checkbox tinted with `accent-color: {colors.primary}` — the checked
 * state is the one place a control is allowed to fill with Action Blue, because
 * it *is* the interactive signal. Radius is {rounded.xs}; the error treatment
 * follows the ink-escalation rule documented in field.tsx.
 */
export interface CheckboxProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "type" | "size"> {
  label?: React.ReactNode;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  containerClassName?: string;
}

export function Checkbox({
  label,
  hint,
  error,
  containerClassName,
  className,
  id,
  ...props
}: CheckboxProps) {
  const reactId = React.useId();
  const controlId = id ?? `checkbox-${reactId}`;
  const hintId = `${controlId}-hint`;
  const errorId = `${controlId}-error`;
  const invalid = Boolean(error);

  return (
    <div className={cn("flex flex-col gap-xxs", containerClassName)}>
      <div className="flex items-start gap-xs">
        <input
          id={controlId}
          type="checkbox"
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? errorId : hint ? hintId : undefined}
          className={cn(
            // The native control is kept (rather than appearance-none) so the
            // tick mark, indeterminate state and platform a11y come for free;
            // `accent-primary` paints it Action Blue when checked.
            "mt-[4px] size-[18px] shrink-0 cursor-pointer rounded-xs accent-primary",
            "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus",
            "disabled:cursor-not-allowed",
            // Error escalation: an ink ring, matching the ink-weight rule in field.tsx.
            invalid && "outline outline-1 outline-offset-2 outline-ink",
            className,
          )}
          {...props}
        />
        {label ? (
          <label htmlFor={controlId} className="cursor-pointer text-body text-ink">
            {label}
          </label>
        ) : null}
      </div>
      {error ? (
        <p id={errorId} className="pl-[26px] text-caption-strong text-ink">
          <span aria-hidden="true">! </span>
          {error}
        </p>
      ) : hint ? (
        <p id={hintId} className="pl-[26px] text-caption text-ink-muted-48">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
