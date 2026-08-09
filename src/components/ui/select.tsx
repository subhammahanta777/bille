"use client";

import * as React from "react";

import { cn } from "./cn";
import { controlClasses, describedBy, Field, type FieldSlots } from "./field";

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

/**
 * Native select on the standard {rounded.sm} control surface. The chevron is
 * drawn in {colors.ink-muted-48} and the browser's own arrow is suppressed so
 * the control matches Input at every breakpoint.
 */
export interface SelectProps
  extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "size">,
    FieldSlots {
  /** Declarative options; ignored when `children` are supplied. */
  options?: readonly SelectOption[];
  /** Adds a leading empty option with this label. */
  placeholder?: string;
  containerClassName?: string;
}

export function Select({
  label,
  hint,
  error,
  options,
  placeholder,
  containerClassName,
  className,
  id,
  required,
  children,
  ...props
}: SelectProps) {
  const reactId = React.useId();
  const controlId = id ?? `select-${reactId}`;
  const hintId = `${controlId}-hint`;
  const errorId = `${controlId}-error`;
  const invalid = Boolean(error);

  return (
    <Field
      label={label}
      hint={hint}
      error={error}
      htmlFor={controlId}
      required={required}
      hintId={hintId}
      errorId={errorId}
      className={containerClassName}
    >
      <div className="relative">
        <select
          id={controlId}
          required={required}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy(Boolean(hint), invalid, hintId, errorId)}
          className={controlClasses(
            "field",
            invalid,
            cn("appearance-none pr-[36px]", className),
          )}
          {...props}
        >
          {placeholder ? <option value="">{placeholder}</option> : null}
          {children ??
            options?.map((option) => (
              <option key={option.value} value={option.value} disabled={option.disabled}>
                {option.label}
              </option>
            ))}
        </select>
        <span
          className="pointer-events-none absolute inset-y-0 right-sm flex items-center text-ink-muted-48"
          aria-hidden="true"
        >
          <svg width="12" height="8" viewBox="0 0 12 8" fill="none">
            <path
              d="M1 1.5 6 6.5l5-5"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
      </div>
    </Field>
  );
}
