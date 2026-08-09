import * as React from "react";

import { format, isNegative, negate, type Money } from "@/lib/money/money";

import { cn } from "./cn";

/**
 * Renders a Money value.
 *
 * Two non-negotiables are enforced here so no caller has to think about them:
 *  - formatting always goes through `format()` from src/lib/money — never
 *    `toLocaleString` on a raw number, never string concatenation;
 *  - digits are set with `tabular-nums`, which is what lets a money column in a
 *    table line up. Every amount in the product renders through this component.
 */
export type MoneyEmphasis = "default" | "strong" | "muted" | "display";

const EMPHASIS: Record<MoneyEmphasis, string> = {
  default: "text-body text-ink",
  strong: "text-body-strong text-ink",
  muted: "text-body text-ink-muted-80",
  display: "font-display text-display-md text-ink",
};

export interface MoneyTextProps extends Omit<React.HTMLAttributes<HTMLSpanElement>, "children"> {
  value: Money;
  /** BCP 47 locale for the currency format. Defaults to the money engine's en-GB. */
  locale?: string;
  emphasis?: MoneyEmphasis;
  /**
   * Wrap negative amounts in parentheses instead of using a minus sign — the
   * accounting convention used on credit notes and statements.
   */
  accounting?: boolean;
}

export function MoneyText({
  value,
  locale,
  emphasis = "default",
  accounting = false,
  className,
  ...props
}: MoneyTextProps) {
  const negative = isNegative(value);
  // `negate()`, not a hand-built `{ amount: -n }`: constructing a Money literal
  // here would skip the engine's currency and safe-integer validation, in the
  // one component that promises every amount goes through src/lib/money.
  const formatted = format(accounting && negative ? negate(value) : value, locale);

  return (
    <span
      className={cn("tabular-nums", EMPHASIS[emphasis], className)}
      data-currency={value.currency}
      {...props}
    >
      {accounting && negative ? `(${formatted})` : formatted}
    </span>
  );
}
