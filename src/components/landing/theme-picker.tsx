"use client";

import * as React from "react";

import { cn } from "@/components/ui";
import { GUEST_THEME_PRESETS } from "@/lib/landing/themes";

/**
 * The four guest themes as swatches.
 *
 * A real `<input type="radio">` group under an `sr-only` — not a row of
 * `<button>`s with `aria-pressed`. Roving arrow-key movement, the single tab
 * stop, the group semantics and the announced checked state all come from the
 * platform, and none of them are worth re-implementing to save a wrapper.
 *
 * Selection is **not** signalled by colour: the swatch is the theme's own
 * palette, so tinting the chosen one would be indistinguishable from the theme
 * simply being darker. It gets the system's ink-weight escalation (a hairline
 * border becomes an ink one) plus a tick glyph, the same not-colour-alone rule
 * `field.tsx` applies to validation.
 */
export interface ThemePickerProps {
  value: string;
  onChange: (key: string) => void;
}

export function ThemePicker({ value, onChange }: ThemePickerProps) {
  const name = React.useId();

  return (
    <fieldset className="min-w-0 border-0 p-0">
      <legend className="mb-xs text-caption-strong text-ink">Theme</legend>
      <div className="flex flex-wrap gap-sm">
        {GUEST_THEME_PRESETS.map((preset) => {
          const checked = preset.key === value;

          return (
            <label
              key={preset.key}
              className={cn(
                "flex cursor-pointer items-center gap-xs rounded-sm border px-sm py-xs",
                "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary-focus",
                checked ? "border-ink bg-canvas-parchment" : "border-hairline bg-canvas",
              )}
            >
              <input
                type="radio"
                name={name}
                value={preset.key}
                checked={checked}
                onChange={() => onChange(preset.key)}
                className="sr-only"
              />
              {/*
                Inline styles, not classes: these hexes are theme data from
                `GUEST_THEME_PRESETS`, not design tokens, and the no-raw-hex
                rule is about the token system — there is no token for "the
                colour this invoice will print in".
              */}
              <span
                aria-hidden="true"
                className="flex size-5 shrink-0 overflow-hidden rounded-xs border border-hairline"
              >
                <span className="w-1/2" style={{ backgroundColor: preset.swatch[0] }} />
                <span className="w-1/2" style={{ backgroundColor: preset.swatch[1] }} />
              </span>
              <span className={checked ? "text-caption-strong text-ink" : "text-caption text-ink"}>
                {preset.label}
              </span>
              <span aria-hidden="true" className="text-caption-strong text-ink">
                {checked ? "✓" : " "}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
