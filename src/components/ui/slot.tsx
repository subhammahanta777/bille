import * as React from "react";

import { cn } from "./cn";

/**
 * A dependency-free stand-in for Radix's `Slot`, used to give primitives an
 * `asChild` escape hatch (typically to render a `next/link` with button
 * styling). The child's own props win over the slot's, except `className`,
 * which is merged.
 */
export interface SlotProps {
  className?: string;
  children?: React.ReactNode;
  [prop: string]: unknown;
}

export function Slot({ children, className, ...slotProps }: SlotProps) {
  if (!React.isValidElement<Record<string, unknown>>(children)) {
    return null;
  }

  const childProps = children.props;

  return React.cloneElement(children, {
    ...slotProps,
    ...childProps,
    className: cn(className, childProps.className as string | undefined),
  } as Record<string, unknown>);
}
