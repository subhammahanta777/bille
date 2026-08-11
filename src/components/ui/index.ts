/**
 * The Finvoyce design-system primitives, encoding DESIGN-apple.md.
 * See ./README.md for the component-key mapping and usage rules.
 */
export { cn, type ClassValue } from "./cn";
export { Slot, type SlotProps } from "./slot";

export { Button, ButtonLink, type ButtonProps, type ButtonLinkProps } from "./button";
// buttonClasses comes from the non-"use client" module directly, so a server
// component (e.g. /login's Google button) can call it without tripping the
// "called a client function from the server" boundary error.
export {
  buttonClasses,
  type ButtonSize,
  type ButtonStyleOptions,
  type ButtonVariant,
} from "./button-classes";

export {
  TextButton,
  TextLink,
  textLinkClasses,
  type TextButtonProps,
  type TextLinkProps,
  type TextLinkStyleOptions,
  type TextLinkTone,
} from "./text-link";

export {
  Card,
  CardBody,
  CardFooter,
  CardHeader,
  type CardHeaderProps,
  type CardPadding,
  type CardProps,
} from "./card";

export {
  Field,
  controlClasses,
  describedBy,
  type ControlVariant,
  type FieldProps,
  type FieldSlots,
} from "./field";
export { Input, SearchGlyph, SearchInput, type InputProps } from "./input";
export { PasswordInput } from "./password-input";
export { Textarea, type TextareaProps } from "./textarea";
export { Select, type SelectOption, type SelectProps } from "./select";
export { Checkbox, type CheckboxProps } from "./checkbox";

export {
  TBody,
  TCell,
  TFoot,
  TH,
  THead,
  TRow,
  Table,
  type TCellProps,
  type THProps,
  type TRowProps,
  type TableProps,
} from "./table";

export {
  Badge,
  DOCUMENT_STATUSES,
  StatusPill,
  documentStatusLabel,
  type BadgeProps,
  type BadgeTone,
  type DocumentStatus,
  type StatusPillProps,
} from "./status-pill";

export { EmptyState, type EmptyStateProps } from "./empty-state";
export { PageHeader, type PageHeaderProps } from "./page-header";
export { SectionDivider, type SectionDividerProps } from "./section-divider";
export { MoneyText, type MoneyEmphasis, type MoneyTextProps } from "./money-text";
