import * as React from "react";

import { cn } from "./cn";

/**
 * Document status ({docs/requirements.md} §Invoices: Draft, Sent, Paid, Unpaid,
 * Overdue) and a generic Badge.
 *
 * DESIGN DECISION — why status is not colour-coded.
 * The system has exactly one accent ({colors.primary}, Action Blue) and it is
 * reserved for "click me". Introducing the usual green/amber/red status palette
 * would add three accents and break the single-accent rule outright. So status
 * is expressed the way the design doc expresses emphasis everywhere else:
 *
 *   1. an ink-tone ladder — the more attention a status needs, the darker it
 *      sits (ink-muted-48 → ink-muted-80 → ink);
 *   2. a surface step — draft is barely there on canvas, unpaid moves onto
 *      parchment, and overdue *inverts* to an ink fill, which is the doc's
 *      "alternate surface before adding chrome" rule applied at pill scale;
 *   3. a leading dot whose fill state (hollow / filled) separates settled from
 *      outstanding, so the meaning does not rest on tone alone.
 *
 * The "single semantic tint" in the system is therefore the ink inversion, used
 * for exactly one thing: the state that needs action now (overdue). Nothing
 * else in the product is allowed to use it, or it stops meaning anything.
 */
export type DocumentStatus = "draft" | "sent" | "paid" | "unpaid" | "overdue";

export type BadgeTone = "quiet" | "neutral" | "strong" | "inverted" | "accent";

const TONE: Record<BadgeTone, string> = {
  quiet: "border-divider-soft bg-canvas text-ink-muted-48",
  neutral: "border-hairline bg-surface-pearl text-ink-muted-80",
  strong: "border-hairline bg-canvas-parchment text-ink",
  inverted: "border-ink bg-ink text-on-dark",
  // `accent` is for interactive chips only (a selected filter), never status.
  accent: "border-primary bg-canvas text-primary",
};

const BADGE_BASE =
  "inline-flex items-center gap-[6px] whitespace-nowrap rounded-pill border px-[10px] py-[3px] font-text text-caption";

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
}

export function Badge({ tone = "neutral", className, children, ...props }: BadgeProps) {
  return (
    <span className={cn(BADGE_BASE, TONE[tone], className)} {...props}>
      {children}
    </span>
  );
}

interface StatusSpec {
  label: string;
  tone: BadgeTone;
  /** true = solid dot (settled / dispatched), false = hollow dot (outstanding). */
  filled: boolean;
}

const STATUS: Record<DocumentStatus, StatusSpec> = {
  draft: { label: "Draft", tone: "quiet", filled: false },
  sent: { label: "Sent", tone: "neutral", filled: true },
  paid: { label: "Paid", tone: "strong", filled: true },
  unpaid: { label: "Unpaid", tone: "strong", filled: false },
  overdue: { label: "Overdue", tone: "inverted", filled: true },
};

export const DOCUMENT_STATUSES = Object.keys(STATUS) as readonly DocumentStatus[];

export function documentStatusLabel(status: DocumentStatus): string {
  return STATUS[status].label;
}

export interface StatusPillProps extends Omit<React.HTMLAttributes<HTMLSpanElement>, "children"> {
  status: DocumentStatus;
  /** Override the visible label (the status still drives the styling). */
  label?: string;
}

export function StatusPill({ status, label, className, ...props }: StatusPillProps) {
  const spec = STATUS[status];

  return (
    <Badge tone={spec.tone} className={className} {...props}>
      <span
        aria-hidden="true"
        className={cn(
          "size-[7px] shrink-0 rounded-full border",
          spec.tone === "inverted"
            ? "border-on-dark"
            : spec.tone === "quiet"
              ? "border-ink-muted-48"
              : "border-ink-muted-80",
          spec.filled && (spec.tone === "inverted" ? "bg-on-dark" : "bg-ink-muted-80"),
        )}
      />
      {label ?? spec.label}
    </Badge>
  );
}
