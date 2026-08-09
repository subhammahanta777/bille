import * as React from "react";
import Link from "next/link";

import { cn } from "./cn";

/**
 * {component.text-link} and {component.text-link-on-dark}.
 *
 * Action Blue on light surfaces, Sky Link Blue on dark ones. Never the other
 * way round — Action Blue disappears against {colors.surface-tile-1}.
 */
export type TextLinkTone = "light" | "dark";

export interface TextLinkStyleOptions {
  tone?: TextLinkTone;
  /** Underline in the resting state. Off by default, matching the reference. */
  underline?: boolean;
  className?: string;
}

const TONE: Record<TextLinkTone, string> = {
  light: "text-primary",
  dark: "text-primary-on-dark",
};

export function textLinkClasses({
  tone = "light",
  underline = false,
  className,
}: TextLinkStyleOptions = {}): string {
  return cn(
    "font-text text-body transition-opacity focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus active:opacity-70",
    TONE[tone],
    underline ? "underline underline-offset-[3px]" : "hover:underline hover:underline-offset-[3px]",
    className,
  );
}

export interface TextLinkProps
  extends Omit<React.ComponentPropsWithoutRef<typeof Link>, "className">,
    TextLinkStyleOptions {
  /** Render a plain `<a>` with `target="_blank"` instead of a client-routed link. */
  external?: boolean;
}

export function TextLink({
  tone = "light",
  underline = false,
  className,
  external = false,
  href,
  children,
  ...props
}: TextLinkProps) {
  const classes = textLinkClasses({ tone, underline, className });

  if (external) {
    return (
      <a
        href={typeof href === "string" ? href : String(href)}
        className={classes}
        target="_blank"
        rel="noreferrer noopener"
        {...props}
      >
        {children}
      </a>
    );
  }

  return (
    <Link href={href} className={classes} {...props}>
      {children}
    </Link>
  );
}

/** A button that reads as an inline link — for in-place actions inside copy. */
export interface TextButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "color">,
    TextLinkStyleOptions {}

export function TextButton({
  tone = "light",
  underline = false,
  className,
  type,
  children,
  ...props
}: TextButtonProps) {
  return (
    <button
      type={type ?? "button"}
      className={cn(
        textLinkClasses({ tone, underline, className }),
        "disabled:cursor-not-allowed disabled:text-ink-muted-48 disabled:no-underline",
      )}
      {...props}
    >
      {children}
    </button>
  );
}
