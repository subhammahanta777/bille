"use client";

import * as React from "react";

import { cn } from "./cn";
import { controlClasses, describedBy, Field, type FieldSlots } from "./field";

/** Multi-line field. Same control surface as Input's `field` variant. */
export interface TextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement>,
    FieldSlots {
  containerClassName?: string;
}

export function Textarea({
  label,
  hint,
  error,
  containerClassName,
  className,
  id,
  required,
  rows,
  ...props
}: TextareaProps) {
  const reactId = React.useId();
  const controlId = id ?? `textarea-${reactId}`;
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
      <textarea
        id={controlId}
        rows={rows ?? 4}
        required={required}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy(Boolean(hint), invalid, hintId, errorId)}
        className={controlClasses("field", invalid, cn("resize-y leading-[1.47]", className))}
        {...props}
      />
    </Field>
  );
}
