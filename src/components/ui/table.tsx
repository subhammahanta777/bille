import * as React from "react";

import { cn } from "./cn";

/**
 * Dense-data table primitives.
 *
 * DESIGN-apple.md documents a low-density marketing language and has no table
 * component, so this is the working-application dialect of the same system:
 * the type ladder, {colors.hairline} separators and the no-shadow rule are kept
 * verbatim; the spacing is tightened to what a list view needs.
 *
 *  - column headers: {typography.caption} in {colors.ink-muted-80}, sentence
 *    case (no uppercase — the system never sets tracking-out capitals)
 *  - body cells: {typography.body} (17px) in {colors.ink}
 *  - numeric columns: right-aligned with `tabular-nums` so digits align down
 *    the column, which is what makes a money column readable
 */
export interface TableProps extends React.TableHTMLAttributes<HTMLTableElement> {
  /** Wrapper class. The wrapper owns the horizontal scroll on narrow viewports. */
  containerClassName?: string;
  caption?: React.ReactNode;
}

export function Table({
  className,
  containerClassName,
  caption,
  children,
  ...props
}: TableProps) {
  return (
    <div className={cn("w-full overflow-x-auto", containerClassName)}>
      <table
        className={cn("w-full border-collapse text-left font-text text-body", className)}
        {...props}
      >
        {caption ? (
          <caption className="pb-sm text-left text-caption text-ink-muted-80">{caption}</caption>
        ) : null}
        {children}
      </table>
    </div>
  );
}

export function THead({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLTableSectionElement>) {
  return (
    <thead className={cn("border-b border-hairline", className)} {...props}>
      {children}
    </thead>
  );
}

export function TBody({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLTableSectionElement>) {
  return (
    <tbody className={className} {...props}>
      {children}
    </tbody>
  );
}

/**
 * Totals row. Sits on parchment so it reads as a summary without a new colour —
 * surface change instead of chrome, per the system's emphasis rule.
 */
export function TFoot({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLTableSectionElement>) {
  return (
    <tfoot className={cn("border-t border-hairline bg-canvas-parchment", className)} {...props}>
      {children}
    </tfoot>
  );
}

export interface TRowProps extends React.HTMLAttributes<HTMLTableRowElement> {
  /** Rows that navigate somewhere get a pointer and a parchment press state. */
  interactive?: boolean;
  selected?: boolean;
}

export function TRow({ className, interactive, selected, children, ...props }: TRowProps) {
  return (
    <tr
      className={cn(
        "border-b border-hairline last:border-b-0",
        interactive && "cursor-pointer transition-colors hover:bg-canvas-parchment",
        selected && "bg-canvas-parchment",
        className,
      )}
      {...props}
    >
      {children}
    </tr>
  );
}

export interface TCellProps extends React.TdHTMLAttributes<HTMLTableCellElement> {
  /** Right-aligns and switches on tabular figures. Use for every money column. */
  numeric?: boolean;
  /** Renders a `<th scope="row">` — for the identifying column of a row. */
  rowHeader?: boolean;
  /** Prevents the cell wrapping (dates, document numbers, status pills). */
  nowrap?: boolean;
}

const CELL_BASE = "px-sm py-[10px] align-middle";

export function TCell({
  numeric = false,
  rowHeader = false,
  nowrap = false,
  className,
  children,
  ...props
}: TCellProps) {
  const classes = cn(
    CELL_BASE,
    "text-body text-ink",
    numeric ? "text-right tabular-nums" : "text-left",
    nowrap && "whitespace-nowrap",
    className,
  );

  if (rowHeader) {
    return (
      <th scope="row" className={cn(classes, "font-normal")} {...props}>
        {children}
      </th>
    );
  }

  return (
    <td className={classes} {...props}>
      {children}
    </td>
  );
}

export interface THProps extends React.ThHTMLAttributes<HTMLTableCellElement> {
  numeric?: boolean;
  nowrap?: boolean;
}

/** Column header cell. */
export function TH({ numeric = false, nowrap = false, className, children, ...props }: THProps) {
  return (
    <th
      scope="col"
      className={cn(
        CELL_BASE,
        "text-caption font-normal text-ink-muted-80",
        numeric ? "text-right tabular-nums" : "text-left",
        nowrap && "whitespace-nowrap",
        className,
      )}
      {...props}
    >
      {children}
    </th>
  );
}
