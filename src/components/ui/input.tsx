"use client";

import * as React from "react";

import { cn } from "./cn";
import { controlClasses, describedBy, Field, type ControlVariant, type FieldSlots } from "./field";

/**
 * {component.search-input} (variant="search", the 44px pill) and the
 * working-form field (variant="field", {rounded.sm} + {colors.hairline}).
 * Body text runs at 17px in both — 16px is not part of this system.
 */
export interface InputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "size">,
    FieldSlots {
  variant?: ControlVariant;
  /** Wrapper class; use `className` for the control itself. */
  containerClassName?: string;
  /** Leading adornment (a search glyph, a currency symbol). */
  leading?: React.ReactNode;
}

export function Input({
  variant = "field",
  label,
  hint,
  error,
  containerClassName,
  className,
  leading,
  id,
  required,
  ...props
}: InputProps) {
  const reactId = React.useId();
  const controlId = id ?? `input-${reactId}`;
  const hintId = `${controlId}-hint`;
  const errorId = `${controlId}-error`;
  const invalid = Boolean(error);

  const control = (
    <input
      id={controlId}
      required={required}
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy(Boolean(hint), invalid, hintId, errorId)}
      className={controlClasses(variant, invalid, cn(leading ? "pl-[42px]" : undefined, className))}
      {...props}
    />
  );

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
      {leading ? (
        <div className="relative">
          <span
            className="pointer-events-none absolute inset-y-0 left-md flex items-center text-caption text-ink-muted-48"
            aria-hidden="true"
          >
            {leading}
          </span>
          {control}
        </div>
      ) : (
        control
      )}
    </Field>
  );
}

/** The magnifying-glass glyph used as the search input's leading adornment. */
export function SearchGlyph() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <circle cx="6" cy="6" r="4.5" stroke="currentColor" strokeWidth="1.5" />
      <path d="M9.5 9.5 13 13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/** Convenience wrapper: the pill search field with its glyph already in place. */
export function SearchInput({ leading, variant, type, ...props }: InputProps) {
  return (
    <Input
      variant={variant ?? "search"}
      type={type ?? "search"}
      leading={leading ?? <SearchGlyph />}
      {...props}
    />
  );
}
