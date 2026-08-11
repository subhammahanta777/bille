"use client";

import * as React from "react";

import { cn } from "@/components/ui";
import { LAYOUT_TEMPLATES } from "@/lib/settings/schema";

/**
 * The three layout templates as a radio group.
 *
 * The a11y is `theme-picker.tsx`'s verbatim: a real `<input type="radio">`
 * group under an `sr-only`, so the single tab stop, the roving arrow-key
 * movement, the group semantics and the announced checked state all come from
 * the platform. Selection is signalled the same not-colour-alone way — an
 * ink-weight border plus a tick glyph — because a layout has no colour to tint
 * in the first place; there is no swatch here for exactly that reason.
 *
 * Each `LAYOUT_TEMPLATES` label is "Name — descriptor"; it is split so the name
 * carries the checked weight and the descriptor stays muted.
 */
export interface TemplatePickerProps {
  value: string;
  onChange: (key: string) => void;
}

export function TemplatePicker({ value, onChange }: TemplatePickerProps) {
  const name = React.useId();

  return (
    <fieldset className="min-w-0 border-0 p-0">
      <legend className="mb-xs text-caption-strong text-ink">Template</legend>
      <div className="flex flex-wrap gap-sm">
        {LAYOUT_TEMPLATES.map((template) => {
          const checked = template.value === value;
          const [templateName, descriptor] = template.label.split(" — ");

          return (
            <label
              key={template.value}
              className={cn(
                "flex cursor-pointer items-center gap-xs rounded-sm border px-sm py-xs",
                "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary-focus",
                checked ? "border-ink bg-canvas-parchment" : "border-hairline bg-canvas",
              )}
            >
              <input
                type="radio"
                name={name}
                value={template.value}
                checked={checked}
                onChange={() => onChange(template.value)}
                className="sr-only"
              />
              <span className="flex flex-col">
                <span
                  className={checked ? "text-caption-strong text-ink" : "text-caption text-ink"}
                >
                  {templateName}
                </span>
                {descriptor ? (
                  <span className="text-caption text-ink-muted-80">{descriptor}</span>
                ) : null}
              </span>
              <span aria-hidden="true" className="text-caption-strong text-ink">
                {checked ? "✓" : " "}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
