/**
 * Vocabulary shared by every document surface.
 *
 * Deliberately **pure**: no database, no `server-only`. The invoice editor is a
 * client component and needs the same labels, status rules and type list that
 * the queries use, and duplicating them is how "Estimate" ends up spelled two
 * ways on two screens.
 */

import type { DocumentStatus, DocumentType, PaymentMethod } from "@/db/schema";

export type { DocumentStatus, DocumentType, PaymentMethod };

export const DOCUMENT_TYPES: readonly DocumentType[] = [
  "invoice",
  "estimate",
  "pro_forma",
  "purchase_order",
  "delivery_note",
  "credit_note",
];

export interface DocumentTypeMeta {
  /** Singular, sentence case: "Invoice". */
  label: string;
  plural: string;
  /** Default numbering prefix when settings carry no scheme for this type. */
  prefix: string;
  /** Does this type carry a due date and take payments? */
  billable: boolean;
}

export const DOCUMENT_TYPE_META: Record<DocumentType, DocumentTypeMeta> = {
  invoice: { label: "Invoice", plural: "Invoices", prefix: "INV", billable: true },
  estimate: { label: "Estimate", plural: "Estimates", prefix: "EST", billable: false },
  pro_forma: { label: "Pro forma", plural: "Pro forma invoices", prefix: "PRO", billable: false },
  purchase_order: {
    label: "Purchase order",
    plural: "Purchase orders",
    prefix: "PO",
    billable: false,
  },
  delivery_note: {
    label: "Delivery note",
    plural: "Delivery notes",
    prefix: "DN",
    billable: false,
  },
  credit_note: { label: "Credit note", plural: "Credit notes", prefix: "CN", billable: true },
};

export function documentTypeLabel(type: DocumentType): string {
  return DOCUMENT_TYPE_META[type].label;
}

export function isDocumentType(value: unknown): value is DocumentType {
  return typeof value === "string" && DOCUMENT_TYPES.includes(value as DocumentType);
}

/* -------------------------------------------------------------------------- */
/* Status                                                                     */
/* -------------------------------------------------------------------------- */

export const DOCUMENT_STATUSES: readonly DocumentStatus[] = [
  "draft",
  "sent",
  "unpaid",
  "paid",
  "overdue",
  "cancelled",
  "accepted",
  "declined",
];

export const DOCUMENT_STATUS_LABELS: Record<DocumentStatus, string> = {
  draft: "Draft",
  sent: "Sent",
  paid: "Paid",
  unpaid: "Unpaid",
  overdue: "Overdue",
  cancelled: "Cancelled",
  accepted: "Accepted",
  declined: "Declined",
};

/**
 * The five statuses `StatusPill` knows how to draw ({@link
 * src/components/ui/status-pill.tsx}). The schema carries three more —
 * cancelled, accepted and declined — which belong to estimates and to voided
 * documents; they are mapped onto the nearest pill rather than given new
 * colours, because the system has exactly one accent and status is not it.
 */
export type PillStatus = "draft" | "sent" | "paid" | "unpaid" | "overdue";

export function statusPillFor(status: DocumentStatus): PillStatus {
  switch (status) {
    case "paid":
    case "accepted":
      return "paid";
    case "overdue":
      return "overdue";
    case "unpaid":
      return "unpaid";
    case "cancelled":
    case "declined":
    case "draft":
      return "draft";
    default:
      return "sent";
  }
}

/** Statuses that mean "issued and still owed". */
export const OPEN_STATUSES: readonly DocumentStatus[] = ["sent", "unpaid", "overdue"];

export function isOpen(status: DocumentStatus): boolean {
  return OPEN_STATUSES.includes(status);
}

/** A document nobody has been shown yet, and which may still be edited freely. */
export function isEditable(status: DocumentStatus): boolean {
  return status === "draft";
}

/* -------------------------------------------------------------------------- */
/* List filters                                                               */
/* -------------------------------------------------------------------------- */

/** The filter chips §4.2 asks for: "All, Paid, Unpaid, and Overdue". */
export const DOCUMENT_FILTERS = [
  "all",
  "draft",
  "paid",
  "unpaid",
  "overdue",
  "sent",
  "accepted",
  "declined",
] as const;
export type DocumentFilter = (typeof DOCUMENT_FILTERS)[number];

/**
 * What an invoice list filters by: money.
 *
 * "Paid", "Unpaid" and "Overdue" describe a payment, which is the whole point
 * of an invoice list.
 */
export const INVOICE_FILTERS: readonly DocumentFilter[] = [
  "all",
  "draft",
  "paid",
  "unpaid",
  "overdue",
];

/**
 * What an estimate list filters by: a decision.
 *
 * An estimate is never paid, unpaid or overdue — it is waiting on a yes or a
 * no. Offering the invoice filters here described a lifecycle estimates do not
 * have, and three of the five chips could only ever return nothing.
 *
 * `accepted` and `declined` were already in `documentStatusEnum` and already
 * set by the accept/decline actions; only the list had never offered them.
 */
export const ESTIMATE_FILTERS: readonly DocumentFilter[] = [
  "all",
  "draft",
  "sent",
  "accepted",
  "declined",
];

/** The filter set for a list showing `types`. Estimates and pro-formas share one. */
export function filtersForTypes(types: readonly DocumentType[]): readonly DocumentFilter[] {
  const decisionOnly = types.every((type) => type === "estimate" || type === "pro_forma");
  return decisionOnly && types.length > 0 ? ESTIMATE_FILTERS : INVOICE_FILTERS;
}

/**
 * Narrows a query-string filter to one this list actually offers.
 *
 * Scoped to `allowed` rather than the whole union so `/invoices?filter=accepted`
 * cannot render a chip row where nothing is selected.
 */
export function parseDocumentFilter(
  value: string | undefined | null,
  allowed: readonly DocumentFilter[] = DOCUMENT_FILTERS,
): DocumentFilter {
  return allowed.includes(value as DocumentFilter) ? (value as DocumentFilter) : "all";
}

export const DOCUMENT_FILTER_LABELS: Record<DocumentFilter, string> = {
  all: "All",
  draft: "Draft",
  paid: "Paid",
  unpaid: "Unpaid",
  overdue: "Overdue",
  sent: "Sent",
  accepted: "Accepted",
  declined: "Declined",
};

/* -------------------------------------------------------------------------- */
/* Payment methods                                                            */
/* -------------------------------------------------------------------------- */

export const PAYMENT_METHODS: readonly PaymentMethod[] = [
  "bank_transfer",
  "card",
  "paypal",
  "cash",
  "cheque",
  "direct_debit",
  "other",
];

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  bank_transfer: "Bank transfer",
  card: "Card",
  paypal: "PayPal",
  cash: "Cash",
  cheque: "Cheque",
  direct_debit: "Direct debit",
  other: "Other",
};

/* -------------------------------------------------------------------------- */
/* Dates                                                                      */
/* -------------------------------------------------------------------------- */

/** "YYYY-MM-DD" for today, in UTC — `date` columns are calendar dates. */
export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Adds whole days to a "YYYY-MM-DD" string without touching the timezone. */
export function addDaysIso(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** 14 April 2026 — the format used across every document surface. */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export function formatInstant(value: Date | null | undefined): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  }).format(value);
}

/** Whole days between two calendar dates. Negative when `to` is in the past. */
export function daysBetween(fromIso: string, toIso: string): number {
  const from = Date.parse(`${fromIso}T00:00:00Z`);
  const to = Date.parse(`${toIso}T00:00:00Z`);
  return Math.round((to - from) / 86_400_000);
}

export const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}
