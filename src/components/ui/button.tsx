"use client";

import * as React from "react";
import Link from "next/link";

import { cn } from "./cn";
import { Slot } from "./slot";

/**
 * {component.button-primary}, {component.button-secondary-pill},
 * {component.button-dark-utility}, {component.button-pearl-capsule},
 * {component.button-store-hero}, {component.button-icon-circular}.
 *
 * Rules encoded here so no caller has to remember them:
 *  - `active:scale-95` is the system-wide press micro-interaction and applies to
 *    every variant ({component.button-primary-active}).
 *  - The focus ring is 2px `{colors.primary-focus}` ({component.button-primary-focus}).
 *  - Radius grammar never mixes: pill = action, sm = compact utility,
 *    md = pearl capsule, full = circular icon chip.
 *  - No shadows. Ever. The one shadow in the system belongs to imagery.
 */
export type ButtonVariant =
  | "primary"
  | "secondary"
  | "darkUtility"
  | "pearl"
  | "storeHero"
  | "iconCircular";

/**
 * `compact` is a working-application concession: a 44px-tall primary pill does
 * not fit the 52px {component.sub-nav-frosted} strip or a dense table row. It
 * keeps the colour, radius and press behaviour and only tightens the metrics.
 */
export type ButtonSize = "default" | "compact";

const BASE =
  "inline-flex select-none items-center justify-center gap-xs whitespace-nowrap font-text transition-transform duration-150 ease-out active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus disabled:cursor-not-allowed disabled:active:scale-100 aria-disabled:cursor-not-allowed";

/** Surface, ink and radius only — never spacing or type (see METRICS). */
const SHAPE: Record<ButtonVariant, string> = {
  primary:
    "rounded-pill bg-primary text-on-primary disabled:bg-divider-soft disabled:text-ink-muted-48",
  secondary:
    "rounded-pill border border-primary bg-transparent text-primary disabled:border-divider-soft disabled:text-ink-muted-48",
  darkUtility:
    "rounded-sm bg-ink text-on-dark disabled:bg-divider-soft disabled:text-ink-muted-48",
  pearl:
    "rounded-md border-[3px] border-divider-soft bg-surface-pearl text-ink-muted-80 disabled:text-ink-muted-48",
  storeHero:
    "rounded-pill bg-primary text-on-primary disabled:bg-divider-soft disabled:text-ink-muted-48",
  iconCircular:
    "rounded-full bg-surface-chip-translucent/64 text-ink disabled:text-ink-muted-48",
};

/**
 * Spacing + type per variant and size. Kept separate from SHAPE so a single CSS
 * property is only ever emitted once (see the note in cn.ts).
 */
const METRICS: Record<ButtonVariant, Record<ButtonSize, string>> = {
  primary: {
    default: "px-[22px] py-[11px] text-body",
    compact: "px-[16px] py-[7px] text-button-utility",
  },
  secondary: {
    default: "px-[22px] py-[11px] text-body",
    compact: "px-[16px] py-[7px] text-button-utility",
  },
  darkUtility: {
    default: "px-[15px] py-[8px] text-button-utility",
    compact: "px-[11px] py-[5px] text-caption",
  },
  pearl: {
    default: "px-[14px] py-[8px] text-caption",
    compact: "px-[10px] py-[5px] text-caption",
  },
  storeHero: {
    default: "px-[28px] py-[14px] text-button-large",
    compact: "px-[22px] py-[11px] text-body",
  },
  iconCircular: {
    default: "size-11 p-0 text-caption",
    compact: "size-9 p-0 text-caption",
  },
};

export interface ButtonStyleOptions {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  className?: string;
}

/**
 * The styling contract on its own, for the rare case where a primitive cannot
 * be used (e.g. a `<label>` acting as a file picker).
 */
export function buttonClasses({
  variant = "primary",
  size = "default",
  fullWidth = false,
  className,
}: ButtonStyleOptions = {}): string {
  return cn(BASE, SHAPE[variant], METRICS[variant][size], fullWidth && "w-full", className);
}

export interface ButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "color">,
    ButtonStyleOptions {
  /** Render the styling onto the single child element instead of a `<button>`. */
  asChild?: boolean;
}

export function Button({
  variant = "primary",
  size = "default",
  fullWidth = false,
  asChild = false,
  className,
  type,
  children,
  ...props
}: ButtonProps) {
  const classes = buttonClasses({ variant, size, fullWidth, className });

  if (asChild) {
    return (
      <Slot className={classes} {...props}>
        {children}
      </Slot>
    );
  }

  return (
    <button type={type ?? "button"} className={classes} {...props}>
      {children}
    </button>
  );
}

export interface ButtonLinkProps
  extends Omit<React.ComponentPropsWithoutRef<typeof Link>, "className">,
    ButtonStyleOptions {}

/**
 * A `next/link` wearing button styling — the navigation-shaped half of the
 * button system. Prefer this over `<Button asChild>` for plain links.
 */
export function ButtonLink({
  variant = "primary",
  size = "default",
  fullWidth = false,
  className,
  children,
  ...props
}: ButtonLinkProps) {
  return (
    <Link className={buttonClasses({ variant, size, fullWidth, className })} {...props}>
      {children}
    </Link>
  );
}
