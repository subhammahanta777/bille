/**
 * Pure presentation helpers for the client directory.
 *
 * No database, no React — just the shaping that both the detail view and its
 * tests need. Keeping the document summary here (rather than inside a Server
 * Component) is what makes it testable, and it is the one piece of arithmetic
 * on this surface, so it goes through `src/lib/money` like everything else.
 */

import type { Client, DocumentStatus, DocumentType } from "@/db/schema";
import { add, money, zero, type Money } from "@/lib/money/money";

/* -------------------------------------------------------------------------- */
/* Client display                                                             */
/* -------------------------------------------------------------------------- */

/** The billing address as display lines, skipping the parts that are unset. */
export function billingAddressLines(
  client: Pick<
    Client,
    | "billingAddressLine1"
    | "billingAddressLine2"
    | "billingCity"
    | "billingRegion"
    | "billingPostalCode"
    | "billingCountry"
  >,
): string[] {
  const cityLine = [client.billingCity, client.billingPostalCode]
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part))
    .join(" ");

  return [
    client.billingAddressLine1,
    client.billingAddressLine2,
    cityLine,
    client.billingRegion,
    client.billingCountry,
  ]
    .map((line) => line?.trim())
    .filter((line): line is string => Boolean(line));
}

/** A website value typed as "acme.com" still has to produce a usable href. */
export function websiteHref(website: string): string | null {
  const trimmed = website.trim();
  if (trimmed === "") return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(trimmed)) return `https://${trimmed}`;
  return null;
}

/* -------------------------------------------------------------------------- */
/* Document display                                                           */
/* -------------------------------------------------------------------------- */

export const DOCUMENT_TYPE_LABELS: Record<DocumentType, string> = {
  invoice: "Invoice",
  estimate: "Estimate",
  pro_forma: "Pro forma",
  purchase_order: "Purchase order",
  delivery_note: "Delivery note",
  credit_note: "Credit note",
};

export function documentTypeLabel(type: DocumentType): string {
  return DOCUMENT_TYPE_LABELS[type] ?? type;
}

/**
 * The five statuses the `StatusPill` primitive knows about, versus the three
 * extra ones the schema carries (`cancelled`, `accepted`, `declined`). Rather
 * than invent pill styling here — which would fork the design system — the
 * extras render as a plain `Badge` with an explicit tone.
 */
export type DocumentStatusView =
  | { kind: "pill"; status: "draft" | "sent" | "paid" | "unpaid" | "overdue" }
  | { kind: "badge"; tone: "quiet" | "neutral" | "strong"; label: string };

export function documentStatusView(status: DocumentStatus): DocumentStatusView {
  switch (status) {
    case "draft":
    case "sent":
    case "paid":
    case "unpaid":
    case "overdue":
      return { kind: "pill", status };
    case "cancelled":
      return { kind: "badge", tone: "quiet", label: "Cancelled" };
    case "accepted":
      return { kind: "badge", tone: "strong", label: "Accepted" };
    case "declined":
      return { kind: "badge", tone: "neutral", label: "Declined" };
  }
}

/**
 * Where a document from the history list opens.
 *
 * The route map in `src/components/shell/nav-routes.ts` gives invoices their own
 * section and everything else the shared `/documents` list, so the link follows
 * that IA rather than inventing a third shape.
 */
export function documentHref(type: DocumentType, id: string): string {
  return type === "invoice" ? `/invoices/${id}` : `/documents/${id}`;
}

/**
 * A business date (`date` columns are `YYYY-MM-DD` strings) rendered for a
 * human.
 *
 * Parsed field by field rather than through `new Date(value)`: an ISO date
 * string is interpreted as UTC midnight, which renders as the *previous* day
 * anywhere west of Greenwich. §6 asks for locale-appropriate formatting, and
 * "the invoice is dated a day earlier than it says" is the failure mode that
 * matters here.
 */
export function formatBusinessDate(value: string | null, locale = "en-GB"): string {
  if (!value) return "—";

  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return value;

  const [, year, month, day] = match;
  const date = new Date(Number(year), Number(month) - 1, Number(day));
  if (Number.isNaN(date.getTime())) return value;

  return new Intl.DateTimeFormat(locale, {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

/* -------------------------------------------------------------------------- */
/* Document history summary                                                   */
/* -------------------------------------------------------------------------- */

/** Statuses that mean "issued and still owed". Mirrors §4.2's overdue rule. */
const OUTSTANDING_STATUSES: readonly DocumentStatus[] = ["sent", "unpaid", "overdue"];
/** Statuses that never count towards an issued total. */
const UNISSUED_STATUSES: readonly DocumentStatus[] = ["draft", "cancelled", "declined"];

export interface DocumentSummaryInput {
  status: DocumentStatus;
  currency: string;
  /** Integer minor units, straight off the `documents` row. */
  totalAmount: number;
}

export interface CurrencyTotals {
  currency: string;
  /** Everything issued: excludes drafts, cancellations and declined quotes. */
  issued: Money;
  /** Issued and not yet settled. */
  outstanding: Money;
}

export interface ClientDocumentSummary {
  count: number;
  /**
   * One entry per currency present on the client's documents. A client can be
   * billed in more than one currency, and adding those together would be
   * meaningless — the money engine refuses it outright.
   */
  byCurrency: CurrencyTotals[];
}

export function summariseClientDocuments(
  documents: readonly DocumentSummaryInput[],
): ClientDocumentSummary {
  const totals = new Map<string, CurrencyTotals>();

  for (const document of documents) {
    const currency = document.currency;
    const entry =
      totals.get(currency) ??
      { currency, issued: zero(currency), outstanding: zero(currency) };

    if (!UNISSUED_STATUSES.includes(document.status)) {
      const amount = money(document.totalAmount, currency);
      entry.issued = add(entry.issued, amount);
      if (OUTSTANDING_STATUSES.includes(document.status)) {
        entry.outstanding = add(entry.outstanding, amount);
      }
    }

    totals.set(currency, entry);
  }

  return {
    count: documents.length,
    byCurrency: [...totals.values()].sort((a, b) => a.currency.localeCompare(b.currency)),
  };
}
