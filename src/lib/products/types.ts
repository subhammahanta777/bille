/**
 * Row shapes the catalogue hands to the rest of the application.
 *
 * Types only, no runtime code and no `server-only`, so a client component can
 * `import type` from here without dragging a Postgres pool into its bundle.
 */

import type { Money } from "@/lib/money/money";

/** One row of the catalogue list view. */
export interface ProductListRow {
  id: string;
  name: string;
  description: string | null;
  /** Stock-keeping / item code. Unique across the catalogue when set. */
  sku: string | null;
  /** Free text: "hour", "item", "per API call". */
  unit: string;
  /** Default price, integer minor units tagged with its currency. */
  unitPrice: Money;
  /** Canonical rate string, e.g. "20" or "5.5". */
  taxRatePercent: string;
  /** `!products.is_archived` — see the note in ./schema.ts. */
  isActive: boolean;
  updatedAt: Date;
}

/** A single catalogue record loaded for the edit form. */
export interface ProductRecord extends ProductListRow {
  createdAt: Date;
}

export interface ProductListPage {
  rows: ProductListRow[];
  /** Rows matching the current filters, across every page. */
  total: number;
  /** Rows in the catalogue regardless of filters — drives the empty state copy. */
  totalUnfiltered: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

/* -------------------------------------------------------------------------- */
/* The invoice line-item picker                                               */
/* -------------------------------------------------------------------------- */

/**
 * One option in the invoice editor's "add a line from the catalogue" control.
 *
 * ## Why this shape
 *
 * The consumer is the line-item editor, and a `document_line_items` row wants
 * `description`, `quantity`, `unit`, `unitPrice` (**major** units, because the
 * column is `numeric(18, 6)`), `discountPercent` and `taxRatePercent`. Handing
 * back a raw `products` row would leave every call site doing the same three
 * conversions — minor→major, rate canonicalisation, and name+description→line
 * description — and the third one would inevitably be done differently in each.
 *
 * So this type carries **both** representations of the price:
 *
 *  - `unitPrice: Money` — integer minor units, for arithmetic and for handing to
 *    `<MoneyText>`; and
 *  - `unitPriceMajor: string` — the exact major-unit decimal string to write
 *    into `document_line_items.unit_price`, and to feed to
 *    `calculateDocumentTotals`, whose `LineItemInput.unitPrice` takes major
 *    units for exactly this reason.
 *
 * They are two spellings of one number and never disagree: `unitPriceMajor` is
 * `toMajorString(unitPrice)`.
 *
 * `lineDescription` is the string to drop into the line's description field —
 * the name, or "name — description" when a description exists — so the picker
 * behaves the same everywhere it appears.
 *
 * ## Usage
 *
 * ```ts
 * const options = await getProductsForPicker({ search: query, currency: doc.currency });
 * const chosen = options.find((option) => option.id === productId);
 *
 * const line: NewDocumentLineItem = {
 *   documentId: doc.id,
 *   productId: chosen.id,
 *   description: chosen.lineDescription,
 *   quantity: "1",
 *   unit: chosen.unit,
 *   unitPrice: chosen.unitPriceMajor,   // major units, numeric(18, 6)
 *   discountPercent: "0",
 *   taxRatePercent: chosen.taxRatePercent,
 *   currency: chosen.currency,
 * };
 * ```
 *
 * Note that a picked product is a **snapshot source**, not a live link: the
 * document keeps `productId` for reporting, but editing the catalogue afterwards
 * must never restate an issued invoice.
 */
export interface ProductPickerOption {
  /** `document_line_items.product_id`. */
  id: string;
  name: string;
  sku: string | null;
  description: string | null;
  /** Ready-made line description: "Name" or "Name — description". */
  lineDescription: string;
  /** `document_line_items.unit`. */
  unit: string;
  /** Integer minor units — for display and arithmetic. */
  unitPrice: Money;
  /** The same price in major units, for `document_line_items.unit_price`. */
  unitPriceMajor: string;
  /** ISO 4217 code the catalogue price is quoted in. */
  currency: string;
  /** Canonical rate string for `document_line_items.tax_rate_percent`. */
  taxRatePercent: string;
  /**
   * True when `currency` differs from the currency asked for in the query. The
   * option is still returned — a Euro price is useful information when raising a
   * Sterling invoice — but the editor must not copy the amount across without
   * the user converting it.
   */
  currencyMismatch: boolean;
}

export interface ProductPickerQuery {
  /** Case-insensitive substring match over name, code and description. */
  search?: string;
  /** The document's currency. Sorts matching-currency entries first. */
  currency?: string;
  /** Defaults to 20 — a picker list, not a report. */
  limit?: number;
  /** Include deactivated entries. Off by default. */
  includeInactive?: boolean;
  /**
   * Restrict to specific ids. Used when re-opening a saved document to resolve
   * the products its lines already reference.
   */
  ids?: readonly string[];
}

/** Account-level defaults a new catalogue entry starts from. */
export interface CatalogueDefaults {
  currency: string;
  taxRatePercent: string;
  /** Configured tax rates from settings, offered as suggestions. */
  taxRateOptions: { label: string; percent: string }[];
}
