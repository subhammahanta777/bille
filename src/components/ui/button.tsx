"use client";

import * as React from "react";
import Link from "next/link";

import { Slot } from "./slot";
import {
  buttonClasses,
  type ButtonSize,
  type ButtonStyleOptions,
  type ButtonVariant,
} from "./button-classes";

// The styling contract lives in ./button-classes (no "use client") so server
// components can call it. Re-exported here so `./button` stays the one import
// site for the whole button system.
export {
  buttonClasses,
  type ButtonSize,
  type ButtonStyleOptions,
  type ButtonVariant,
} from "./button-classes";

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
