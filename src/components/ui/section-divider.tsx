import * as React from "react";

import { cn } from "./cn";

/**
 * On marketing tiles the surface change IS the divider; inside the application
 * there is no surface change to lean on, so the divider degrades to the system
 * hairline ({colors.hairline}) — never a shadow, never a heavier rule.
 *
 * With a `label`, the hairline runs either side of a {typography.caption}
 * caption in {colors.ink-muted-80}.
 */
export interface SectionDividerProps extends React.HTMLAttributes<HTMLDivElement> {
  label?: React.ReactNode;
  /** Vertical rhythm around the rule. */
  spacing?: "sm" | "md" | "lg";
}

const SPACING = {
  sm: "my-md",
  md: "my-lg",
  lg: "my-xl",
} as const;

export function SectionDivider({
  label,
  spacing = "md",
  className,
  ...props
}: SectionDividerProps) {
  if (!label) {
    return <hr className={cn("border-0 border-t border-hairline", SPACING[spacing], className)} />;
  }

  return (
    <div
      className={cn("flex items-center gap-sm", SPACING[spacing], className)}
      role="separator"
      {...props}
    >
      <span className="h-px flex-1 bg-hairline" />
      <span className="text-caption text-ink-muted-80">{label}</span>
      <span className="h-px flex-1 bg-hairline" />
    </div>
  );
}
