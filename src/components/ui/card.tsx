import * as React from "react";

import { cn } from "./cn";

/**
 * {component.store-utility-card}: white canvas, 1px {colors.hairline} border,
 * {rounded.lg} (18px), {spacing.lg} (24px) padding, and — per the shadow
 * philosophy — no shadow. Elevation is expressed by the surface change alone.
 */
export type CardPadding = "none" | "sm" | "md" | "lg";

const PADDING: Record<CardPadding, string> = {
  none: "",
  sm: "p-sm",
  md: "p-md",
  lg: "p-lg",
};

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  padding?: CardPadding;
  /** Parchment fill, for a card that must sit on a white canvas and still read. */
  tone?: "canvas" | "parchment";
}

export function Card({
  padding = "lg",
  tone = "canvas",
  className,
  children,
  ...props
}: CardProps) {
  return (
    <div
      className={cn(
        "rounded-lg border border-hairline",
        tone === "canvas" ? "bg-canvas" : "bg-canvas-parchment",
        PADDING[padding],
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export interface CardHeaderProps extends Omit<React.HTMLAttributes<HTMLDivElement>, "title"> {
  title: React.ReactNode;
  description?: React.ReactNode;
  /** Right-aligned action slot (a Button, a TextLink, a filter). */
  action?: React.ReactNode;
}

export function CardHeader({
  title,
  description,
  action,
  className,
  children,
  ...props
}: CardHeaderProps) {
  return (
    <div className={cn("flex items-start justify-between gap-md", className)} {...props}>
      <div className="min-w-0">
        <h2 className="font-display text-body-strong text-ink">{title}</h2>
        {description ? (
          <p className="mt-xxs text-caption text-ink-muted-80">{description}</p>
        ) : null}
        {children}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

/** Body region of a card that already used CardHeader. */
export function CardBody({ className, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("mt-md", className)} {...props}>
      {children}
    </div>
  );
}

/**
 * A card footer separated by a hairline. The negative insets pull the rule to
 * the card edge when the card uses the default {spacing.lg} padding.
 */
export function CardFooter({ className, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("-mx-lg mt-lg border-t border-hairline px-lg pt-md", className)}
      {...props}
    >
      {children}
    </div>
  );
}
