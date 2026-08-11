/**
 * The export schema: what every CSV contains, column by column.
 *
 * §6 of the spec asks for "data export in open formats (CSV for records, PDF for
 * documents) so the business is never locked in". An export nobody can read is
 * not an escape hatch, so this module is written as a *contract*: the column
 * names are the database column names, they are documented here in one place,
 * and `schema-doc.ts` turns this same structure into the `SCHEMA.md` that ships
 * inside every backup archive.
 *
 * The module is deliberately **pure** — column metadata plus row mappers that
 * are plain functions of a plain object. No database, no `server-only`. The
 * queries that feed the mappers live in `./rows.ts`; keeping them apart is what
 * makes "does the mapper still emit exactly the documented columns?" a unit test
 * rather than a hope.
 *
 * Money is written in **major units as an exact decimal string** (`1234.50`),
 * produced by the money engine's `toMajorString`, and always paired with its
 * `currency` column. Minor units would be unreadable in a spreadsheet and a
 * float would be wrong; a decimal string is both.
 */

import type {
  AttachmentKind,
  AuditAction,
  DocumentStatus,
  DocumentType,
  LogoPlacement,
  PaymentMethod,
  RecurringInterval,
  ThemeScope,
  UserRole,
} from "@/db/schema";
import { money, toMajorString } from "@/lib/money/money";

import type { CsvValue } from "./csv";

/** One row of an export, keyed by column name. */
export type CsvRecord = Record<string, CsvValue>;

/** Value shapes a column may hold, for the generated schema document. */
export type ExportColumnType =
  | "uuid"
  | "text"
  | "integer"
  | "decimal"
  | "money"
  | "currency"
  | "percent"
  | "date"
  | "timestamp"
  | "boolean"
  | "enum"
  | "json";

export interface ExportColumn {
  /** Header text. Identical to the database column unless marked derived. */
  name: string;
  type: ExportColumnType;
  /** One line, written for whoever opens the file in five years. */
  description: string;
  /** Permitted values, for `enum` columns. */
  values?: readonly string[];
  /** True when the column is computed for the export, not stored. */
  derived?: boolean;
}

export type ExportDatasetId =
  | "clients"
  | "products"
  | "documents"
  | "document_line_items"
  | "payments"
  | "expenses"
  | "themes"
  | "brand_assets"
  | "attachments"
  | "recurring_invoices"
  | "recurring_invoice_line_items"
  | "numbering_sequences"
  | "users"
  | "audit_log";

export interface ExportDataset {
  id: ExportDatasetId;
  /** Title case, for the exports screen. */
  label: string;
  description: string;
  /**
   * `financial` datasets carry money or the records money is derived from;
   * `branding` is the look of a document rather than its contents. The
   * permission check does not branch on this — `export_data` gates the lot —
   * but the screen says which is which so nobody is surprised, and groups the
   * list by it so a dozen datasets read as three short tables.
   */
  sensitivity: "records" | "financial" | "branding";
  /** Offered as its own download on `/exports`. Everything is in the backup. */
  downloadable: boolean;
  columns: readonly ExportColumn[];
}

/* -------------------------------------------------------------------------- */
/* Shared value helpers                                                       */
/* -------------------------------------------------------------------------- */

const DOCUMENT_TYPES: readonly DocumentType[] = [
  "invoice",
  "estimate",
  "pro_forma",
  "purchase_order",
  "delivery_note",
  "credit_note",
];

const DOCUMENT_STATUSES: readonly DocumentStatus[] = [
  "draft",
  "sent",
  "paid",
  "unpaid",
  "overdue",
  "cancelled",
  "accepted",
  "declined",
];

const PAYMENT_METHODS: readonly PaymentMethod[] = [
  "bank_transfer",
  "card",
  "paypal",
  "cash",
  "cheque",
  "direct_debit",
  "other",
];

/**
 * Minor units to an exact major-unit decimal string, through the money engine.
 *
 * Never `amount / 100`: JPY has no minor unit and KWD has three, and the engine
 * is the only thing in the codebase that knows which is which.
 */
export function majorUnits(
  amount: number | null | undefined,
  currency: string | null | undefined,
): string | null {
  if (amount === null || amount === undefined) return null;
  if (!currency) return null;
  return toMajorString(money(amount, currency));
}

/** Dates are already ISO `YYYY-MM-DD` strings in the schema; timestamps are Dates. */
function instant(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

/** JSON columns travel as compact JSON text so one cell round-trips losslessly. */
function jsonCell(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return JSON.stringify(value);
}

/* -------------------------------------------------------------------------- */
/* clients                                                                    */
/* -------------------------------------------------------------------------- */

export interface ClientExportRow {
  id: string;
  companyName: string;
  contactPerson: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  billingAddressLine1: string | null;
  billingAddressLine2: string | null;
  billingCity: string | null;
  billingRegion: string | null;
  billingPostalCode: string | null;
  billingCountry: string | null;
  taxNumber: string | null;
  registrationNumber: string | null;
  currency: string;
  defaultPaymentTermsDays: number | null;
  brandAssetId: string | null;
  notes: string | null;
  isArchived: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export const clientsDataset: ExportDataset = {
  id: "clients",
  label: "Clients",
  description: "The client directory: contact details, billing address and tax identifiers.",
  sensitivity: "records",
  downloadable: true,
  columns: [
    { name: "id", type: "uuid", description: "Stable identifier, referenced by documents.client_id." },
    { name: "company_name", type: "text", description: "Client's trading or legal name." },
    { name: "contact_person", type: "text", description: "Named contact at the client." },
    { name: "email", type: "text", description: "Primary email; where documents are sent." },
    { name: "phone", type: "text", description: "Contact telephone number." },
    { name: "website", type: "text", description: "Client website." },
    { name: "billing_address_line1", type: "text", description: "First line of the billing address." },
    { name: "billing_address_line2", type: "text", description: "Second line of the billing address." },
    { name: "billing_city", type: "text", description: "Billing city or town." },
    { name: "billing_region", type: "text", description: "Billing county, state or region." },
    { name: "billing_postal_code", type: "text", description: "Billing postal or ZIP code." },
    { name: "billing_country", type: "text", description: "ISO 3166-1 alpha-2 country code." },
    { name: "tax_number", type: "text", description: "VAT or GST registration number." },
    { name: "registration_number", type: "text", description: "Company registration number." },
    { name: "currency", type: "currency", description: "ISO 4217 default currency for this client." },
    { name: "default_payment_terms_days", type: "integer", description: "Overrides the account payment terms when set." },
    { name: "brand_asset_id", type: "uuid", description: "Per-client logo, referencing brand_assets.id." },
    { name: "notes", type: "text", description: "Free-text internal notes." },
    { name: "is_archived", type: "boolean", description: "Archived clients are hidden from pickers." },
    { name: "created_at", type: "timestamp", description: "ISO 8601 creation instant, UTC." },
    { name: "updated_at", type: "timestamp", description: "ISO 8601 last-modified instant, UTC." },
  ],
};

export function mapClientRow(row: ClientExportRow): CsvRecord {
  return {
    id: row.id,
    company_name: row.companyName,
    contact_person: row.contactPerson,
    email: row.email,
    phone: row.phone,
    website: row.website,
    billing_address_line1: row.billingAddressLine1,
    billing_address_line2: row.billingAddressLine2,
    billing_city: row.billingCity,
    billing_region: row.billingRegion,
    billing_postal_code: row.billingPostalCode,
    billing_country: row.billingCountry,
    tax_number: row.taxNumber,
    registration_number: row.registrationNumber,
    currency: row.currency,
    default_payment_terms_days: row.defaultPaymentTermsDays,
    brand_asset_id: row.brandAssetId,
    notes: row.notes,
    is_archived: row.isArchived,
    created_at: instant(row.createdAt),
    updated_at: instant(row.updatedAt),
  };
}

/* -------------------------------------------------------------------------- */
/* products                                                                   */
/* -------------------------------------------------------------------------- */

export interface ProductExportRow {
  id: string;
  name: string;
  description: string | null;
  sku: string | null;
  defaultUnit: string;
  defaultUnitPrice: number;
  currency: string;
  defaultTaxRatePercent: string;
  isArchived: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export const productsDataset: ExportDataset = {
  id: "products",
  label: "Products and services",
  description: "The catalogue that seeds document lines.",
  sensitivity: "financial",
  downloadable: true,
  columns: [
    { name: "id", type: "uuid", description: "Stable identifier, referenced by line items." },
    { name: "name", type: "text", description: "Catalogue entry name." },
    { name: "description", type: "text", description: "Default line description." },
    { name: "sku", type: "text", description: "Stock-keeping unit; unique when present." },
    { name: "default_unit", type: "text", description: 'Unit of sale — "hour", "item", "kg".' },
    { name: "default_unit_price", type: "money", description: "Unit price in major units, exact decimal." },
    { name: "currency", type: "currency", description: "ISO 4217 code the price is quoted in." },
    { name: "default_tax_rate_percent", type: "percent", description: "Default tax rate, e.g. 20 for 20%." },
    { name: "is_archived", type: "boolean", description: "Archived entries are hidden from pickers." },
    { name: "created_at", type: "timestamp", description: "ISO 8601 creation instant, UTC." },
    { name: "updated_at", type: "timestamp", description: "ISO 8601 last-modified instant, UTC." },
  ],
};

export function mapProductRow(row: ProductExportRow): CsvRecord {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    sku: row.sku,
    default_unit: row.defaultUnit,
    default_unit_price: majorUnits(row.defaultUnitPrice, row.currency),
    currency: row.currency,
    default_tax_rate_percent: row.defaultTaxRatePercent,
    is_archived: row.isArchived,
    created_at: instant(row.createdAt),
    updated_at: instant(row.updatedAt),
  };
}

/* -------------------------------------------------------------------------- */
/* documents                                                                  */
/* -------------------------------------------------------------------------- */

export interface DocumentExportRow {
  id: string;
  documentType: DocumentType;
  number: string | null;
  status: DocumentStatus;
  clientId: string | null;
  clientName: string | null;
  reference: string | null;
  issueDate: string;
  deliveryDate: string | null;
  dueDate: string | null;
  currency: string;
  subtotalAmount: number;
  discountTotalAmount: number;
  netTotalAmount: number;
  taxTotalAmount: number;
  totalAmount: number;
  depositAmount: number;
  paidAmount: number;
  notes: string | null;
  footerText: string | null;
  paymentInstructions: string | null;
  themeId: string | null;
  brandAssetId: string | null;
  convertedFromDocumentId: string | null;
  recurringInvoiceId: string | null;
  sentAt: Date | null;
  paidAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export const documentsDataset: ExportDataset = {
  id: "documents",
  label: "Documents",
  description:
    "Every invoice, estimate, pro forma, purchase order, delivery note and credit note, with its frozen totals.",
  sensitivity: "financial",
  downloadable: true,
  columns: [
    { name: "id", type: "uuid", description: "Stable identifier; the key line items and payments join on." },
    { name: "document_type", type: "enum", values: DOCUMENT_TYPES, description: "Which kind of document this row is." },
    { name: "number", type: "text", description: "Issued number. Empty for drafts, which have not been allocated one." },
    { name: "status", type: "enum", values: DOCUMENT_STATUSES, description: "Lifecycle status; overdue is derived from the due date." },
    { name: "client_id", type: "uuid", description: "References clients.id. Empty on a draft with no client yet." },
    { name: "client_name", type: "text", derived: true, description: "clients.company_name, joined in so the file reads on its own." },
    { name: "reference", type: "text", description: "The client's own order or PO reference." },
    { name: "issue_date", type: "date", description: "Date of issue, YYYY-MM-DD." },
    { name: "delivery_date", type: "date", description: "Supply or delivery date where the document carries one." },
    { name: "due_date", type: "date", description: "Payment due date, YYYY-MM-DD." },
    { name: "currency", type: "currency", description: "ISO 4217 code every amount on this row is in." },
    { name: "subtotal_amount", type: "money", description: "Sum of line subtotals before discount." },
    { name: "discount_total_amount", type: "money", description: "Total discount applied." },
    { name: "net_total_amount", type: "money", description: "Subtotal less discount, before tax." },
    { name: "tax_total_amount", type: "money", description: "Total tax." },
    { name: "total_amount", type: "money", description: "Gross total payable." },
    { name: "deposit_amount", type: "money", description: "Requested deposit, if any." },
    { name: "paid_amount", type: "money", derived: true, description: "Sum of payments recorded against this document." },
    { name: "balance_amount", type: "money", derived: true, description: "total_amount less paid_amount." },
    { name: "notes", type: "text", description: "Notes printed on the document." },
    { name: "footer_text", type: "text", description: "Footer text printed on the document." },
    { name: "payment_instructions", type: "text", description: "Payment wording overriding the theme default." },
    { name: "theme_id", type: "uuid", description: "References themes.id when the document pins a theme." },
    { name: "brand_asset_id", type: "uuid", description: "References brand_assets.id when the document pins a logo." },
    { name: "converted_from_document_id", type: "uuid", description: "The document this one was raised from." },
    { name: "recurring_invoice_id", type: "uuid", description: "The recurring definition that generated this document." },
    { name: "sent_at", type: "timestamp", description: "When the document was sent, ISO 8601 UTC." },
    { name: "paid_at", type: "timestamp", description: "When the document was settled, ISO 8601 UTC." },
    { name: "created_at", type: "timestamp", description: "ISO 8601 creation instant, UTC." },
    { name: "updated_at", type: "timestamp", description: "ISO 8601 last-modified instant, UTC." },
  ],
};

export function mapDocumentRow(row: DocumentExportRow): CsvRecord {
  return {
    id: row.id,
    document_type: row.documentType,
    number: row.number,
    status: row.status,
    client_id: row.clientId,
    client_name: row.clientName,
    reference: row.reference,
    issue_date: row.issueDate,
    delivery_date: row.deliveryDate,
    due_date: row.dueDate,
    currency: row.currency,
    subtotal_amount: majorUnits(row.subtotalAmount, row.currency),
    discount_total_amount: majorUnits(row.discountTotalAmount, row.currency),
    net_total_amount: majorUnits(row.netTotalAmount, row.currency),
    tax_total_amount: majorUnits(row.taxTotalAmount, row.currency),
    total_amount: majorUnits(row.totalAmount, row.currency),
    deposit_amount: majorUnits(row.depositAmount, row.currency),
    paid_amount: majorUnits(row.paidAmount, row.currency),
    // Subtraction in minor units: integers, so exact by construction.
    balance_amount: majorUnits(row.totalAmount - row.paidAmount, row.currency),
    notes: row.notes,
    footer_text: row.footerText,
    payment_instructions: row.paymentInstructions,
    theme_id: row.themeId,
    brand_asset_id: row.brandAssetId,
    converted_from_document_id: row.convertedFromDocumentId,
    recurring_invoice_id: row.recurringInvoiceId,
    sent_at: instant(row.sentAt),
    paid_at: instant(row.paidAt),
    created_at: instant(row.createdAt),
    updated_at: instant(row.updatedAt),
  };
}

/* -------------------------------------------------------------------------- */
/* document_line_items                                                        */
/* -------------------------------------------------------------------------- */

export interface LineItemExportRow {
  id: string;
  documentId: string;
  documentNumber: string | null;
  documentType: DocumentType | null;
  productId: string | null;
  description: string;
  quantity: string;
  unit: string | null;
  unitPrice: string;
  discountPercent: string;
  taxRatePercent: string;
  currency: string;
  lineSubtotalAmount: number;
  lineDiscountAmount: number;
  lineNetAmount: number;
  lineTaxAmount: number;
  lineTotalAmount: number;
  sortOrder: number;
}

export const lineItemsDataset: ExportDataset = {
  id: "document_line_items",
  label: "Document line items",
  description: "Every line on every document, with its computed money columns.",
  sensitivity: "financial",
  downloadable: true,
  columns: [
    { name: "id", type: "uuid", description: "Line identifier." },
    { name: "document_id", type: "uuid", description: "References documents.id." },
    { name: "document_number", type: "text", derived: true, description: "The parent document's number, joined in." },
    { name: "document_type", type: "enum", values: DOCUMENT_TYPES, derived: true, description: "The parent document's type, joined in." },
    { name: "product_id", type: "uuid", description: "Catalogue entry the line was seeded from, if any." },
    { name: "description", type: "text", description: "Line description as printed." },
    { name: "quantity", type: "decimal", description: "Quantity, up to six decimal places." },
    { name: "unit", type: "text", description: "Unit shown on the line." },
    { name: "unit_price", type: "decimal", description: "Unit price in MAJOR units, up to six decimal places." },
    { name: "discount_percent", type: "percent", description: "Line discount, e.g. 10 for 10%." },
    { name: "tax_rate_percent", type: "percent", description: "Line tax rate, e.g. 20 for 20%." },
    { name: "currency", type: "currency", description: "ISO 4217 code for the money columns on this row." },
    { name: "line_subtotal_amount", type: "money", description: "Quantity times unit price, before discount." },
    { name: "line_discount_amount", type: "money", description: "Discount applied to this line." },
    { name: "line_net_amount", type: "money", description: "Subtotal less discount, before tax." },
    { name: "line_tax_amount", type: "money", description: "Tax on this line." },
    { name: "line_total_amount", type: "money", description: "Net plus tax." },
    { name: "sort_order", type: "integer", description: "Position of the line on the document, ascending." },
  ],
};

export function mapLineItemRow(row: LineItemExportRow): CsvRecord {
  return {
    id: row.id,
    document_id: row.documentId,
    document_number: row.documentNumber,
    document_type: row.documentType,
    product_id: row.productId,
    description: row.description,
    quantity: row.quantity,
    unit: row.unit,
    unit_price: row.unitPrice,
    discount_percent: row.discountPercent,
    tax_rate_percent: row.taxRatePercent,
    currency: row.currency,
    line_subtotal_amount: majorUnits(row.lineSubtotalAmount, row.currency),
    line_discount_amount: majorUnits(row.lineDiscountAmount, row.currency),
    line_net_amount: majorUnits(row.lineNetAmount, row.currency),
    line_tax_amount: majorUnits(row.lineTaxAmount, row.currency),
    line_total_amount: majorUnits(row.lineTotalAmount, row.currency),
    sort_order: row.sortOrder,
  };
}

/* -------------------------------------------------------------------------- */
/* payments                                                                   */
/* -------------------------------------------------------------------------- */

export interface PaymentExportRow {
  id: string;
  documentId: string;
  documentNumber: string | null;
  clientName: string | null;
  amount: number;
  currency: string;
  paidAt: Date;
  method: PaymentMethod;
  reference: string | null;
  notes: string | null;
  recordedByUserId: string | null;
  createdAt: Date;
}

export const paymentsDataset: ExportDataset = {
  id: "payments",
  label: "Payments",
  description: "Money received against documents. Negative amounts are refunds.",
  sensitivity: "financial",
  downloadable: true,
  columns: [
    { name: "id", type: "uuid", description: "Payment identifier." },
    { name: "document_id", type: "uuid", description: "References documents.id." },
    { name: "document_number", type: "text", derived: true, description: "The paid document's number, joined in." },
    { name: "client_name", type: "text", derived: true, description: "The paying client's name, joined in." },
    { name: "amount", type: "money", description: "Amount received, major units. Negative for a refund." },
    { name: "currency", type: "currency", description: "ISO 4217 code of the payment." },
    { name: "paid_at", type: "timestamp", description: "When the money arrived, ISO 8601 UTC." },
    { name: "method", type: "enum", values: PAYMENT_METHODS, description: "How the payment was made." },
    { name: "reference", type: "text", description: "Bank reference, transaction id or cheque number." },
    { name: "notes", type: "text", description: "Free-text note recorded with the payment." },
    { name: "recorded_by_user_id", type: "uuid", description: "References users.id." },
    { name: "created_at", type: "timestamp", description: "ISO 8601 creation instant, UTC." },
  ],
};

export function mapPaymentRow(row: PaymentExportRow): CsvRecord {
  return {
    id: row.id,
    document_id: row.documentId,
    document_number: row.documentNumber,
    client_name: row.clientName,
    amount: majorUnits(row.amount, row.currency),
    currency: row.currency,
    paid_at: instant(row.paidAt),
    method: row.method,
    reference: row.reference,
    notes: row.notes,
    recorded_by_user_id: row.recordedByUserId,
    created_at: instant(row.createdAt),
  };
}

/* -------------------------------------------------------------------------- */
/* expenses                                                                   */
/* -------------------------------------------------------------------------- */

export interface ExpenseExportRow {
  id: string;
  vendor: string;
  description: string | null;
  expenseDate: string;
  category: string | null;
  amount: number;
  taxAmount: number;
  taxRatePercent: string | null;
  currency: string;
  paymentMethod: PaymentMethod | null;
  reference: string | null;
  notes: string | null;
  clientId: string | null;
  clientName: string | null;
  isBillable: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export const expensesDataset: ExportDataset = {
  id: "expenses",
  label: "Expenses",
  description: "Recorded costs, with recoverable tax split out.",
  sensitivity: "financial",
  downloadable: true,
  columns: [
    { name: "id", type: "uuid", description: "Expense identifier." },
    { name: "vendor", type: "text", description: "Who was paid." },
    { name: "description", type: "text", description: "What was bought." },
    { name: "expense_date", type: "date", description: "Date of the expense, YYYY-MM-DD." },
    { name: "category", type: "text", description: "Free-text category; empty means uncategorised." },
    { name: "amount", type: "money", description: "Net amount in major units." },
    { name: "tax_amount", type: "money", description: "Recoverable tax in major units." },
    { name: "gross_amount", type: "money", derived: true, description: "amount plus tax_amount." },
    { name: "tax_rate_percent", type: "percent", description: "Tax rate applied, where recorded." },
    { name: "currency", type: "currency", description: "ISO 4217 code of the expense." },
    { name: "payment_method", type: "enum", values: PAYMENT_METHODS, description: "How the expense was paid." },
    { name: "reference", type: "text", description: "Receipt or transaction reference." },
    { name: "notes", type: "text", description: "Free-text note." },
    { name: "client_id", type: "uuid", description: "References clients.id when the cost is attributed." },
    { name: "client_name", type: "text", derived: true, description: "The attributed client's name, joined in." },
    { name: "is_billable", type: "boolean", description: "Whether the cost is to be rebilled." },
    { name: "created_at", type: "timestamp", description: "ISO 8601 creation instant, UTC." },
    { name: "updated_at", type: "timestamp", description: "ISO 8601 last-modified instant, UTC." },
  ],
};

export function mapExpenseRow(row: ExpenseExportRow): CsvRecord {
  return {
    id: row.id,
    vendor: row.vendor,
    description: row.description,
    expense_date: row.expenseDate,
    category: row.category,
    amount: majorUnits(row.amount, row.currency),
    tax_amount: majorUnits(row.taxAmount, row.currency),
    gross_amount: majorUnits(row.amount + row.taxAmount, row.currency),
    tax_rate_percent: row.taxRatePercent,
    currency: row.currency,
    payment_method: row.paymentMethod,
    reference: row.reference,
    notes: row.notes,
    client_id: row.clientId,
    client_name: row.clientName,
    is_billable: row.isBillable,
    created_at: instant(row.createdAt),
    updated_at: instant(row.updatedAt),
  };
}

/* -------------------------------------------------------------------------- */
/* Branding: themes and brand assets (§5.1.4)                                 */
/* -------------------------------------------------------------------------- */

export interface BrandAssetExportRow {
  id: string;
  name: string;
  storagePath: string;
  originalFilename: string;
  mimeType: string;
  byteSize: number;
  width: number | null;
  height: number | null;
  placement: LogoPlacement;
  renderWidthPt: string | null;
  checksum: string | null;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export const brandAssetsDataset: ExportDataset = {
  id: "brand_assets",
  label: "Brand assets",
  description:
    "Logo metadata. The image files themselves are in assets/brand/ inside the backup archive, named by storage_path.",
  sensitivity: "branding",
  downloadable: true,
  columns: [
    { name: "id", type: "uuid", description: "Brand asset identifier." },
    { name: "name", type: "text", description: "Brand profile name." },
    { name: "storage_path", type: "text", description: "Path inside assets/brand/ in the backup archive." },
    { name: "original_filename", type: "text", description: "Filename as uploaded." },
    { name: "mime_type", type: "text", description: "Sniffed content type of the image." },
    { name: "byte_size", type: "integer", description: "Size of the image in bytes." },
    { name: "width", type: "integer", description: "Intrinsic pixel width; empty for SVG." },
    { name: "height", type: "integer", description: "Intrinsic pixel height; empty for SVG." },
    { name: "placement", type: "enum", values: ["header_left", "header_center", "header_right"], description: "Where the logo sits on the document." },
    { name: "render_width_pt", type: "decimal", description: "Rendered width on the document, in points." },
    { name: "checksum", type: "text", description: "SHA-256 of the image bytes; verify the restored file against this." },
    { name: "is_default", type: "boolean", description: "Whether this is the account-wide default logo." },
    { name: "created_at", type: "timestamp", description: "ISO 8601 creation instant, UTC." },
    { name: "updated_at", type: "timestamp", description: "ISO 8601 last-modified instant, UTC." },
  ],
};

export function mapBrandAssetRow(row: BrandAssetExportRow): CsvRecord {
  return {
    id: row.id,
    name: row.name,
    storage_path: row.storagePath,
    original_filename: row.originalFilename,
    mime_type: row.mimeType,
    byte_size: row.byteSize,
    width: row.width,
    height: row.height,
    placement: row.placement,
    render_width_pt: row.renderWidthPt,
    checksum: row.checksum,
    is_default: row.isDefault,
    created_at: instant(row.createdAt),
    updated_at: instant(row.updatedAt),
  };
}

export interface ThemeExportRow {
  id: string;
  name: string;
  description: string | null;
  scope: ThemeScope;
  documentType: DocumentType | null;
  isDefault: boolean;
  isSystem: boolean;
  brandAssetId: string | null;
  layoutTemplateKey: string;
  logoPlacement: LogoPlacement | null;
  /** Whole-row snapshot of the palette, typography and visibility flags. */
  configuration: Record<string, unknown>;
  footerText: string | null;
  thankYouNote: string | null;
  paymentTermsText: string | null;
  legalDisclaimer: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export const themesDataset: ExportDataset = {
  id: "themes",
  label: "Themes",
  description:
    "Named document styling. The palette, typography and field-visibility flags travel as one JSON column so a future field is never silently dropped.",
  sensitivity: "branding",
  downloadable: true,
  columns: [
    { name: "id", type: "uuid", description: "Theme identifier." },
    { name: "name", type: "text", description: "Theme name." },
    { name: "description", type: "text", description: "What the theme is for." },
    { name: "scope", type: "enum", values: ["account", "document_type"], description: "Account-wide default, or the default for one document type." },
    { name: "document_type", type: "enum", values: DOCUMENT_TYPES, description: "Which type the theme is scoped to, when scope is document_type." },
    { name: "is_default", type: "boolean", description: "Whether this theme is the default within its scope." },
    { name: "is_system", type: "boolean", description: "Built-in themes cannot be deleted, only copied." },
    { name: "brand_asset_id", type: "uuid", description: "References brand_assets.id." },
    { name: "layout_template_key", type: "text", description: "Which built-in PDF layout renders this theme." },
    { name: "logo_placement", type: "enum", values: ["header_left", "header_center", "header_right"], description: "Overrides the brand asset's own placement." },
    { name: "configuration", type: "json", description: "JSON object of colours, fonts and field-visibility flags." },
    { name: "footer_text", type: "text", description: "Footer printed on documents using this theme." },
    { name: "thank_you_note", type: "text", description: "Closing note." },
    { name: "payment_terms_text", type: "text", description: "Payment terms wording." },
    { name: "legal_disclaimer", type: "text", description: "Legal disclaimer wording." },
    { name: "created_at", type: "timestamp", description: "ISO 8601 creation instant, UTC." },
    { name: "updated_at", type: "timestamp", description: "ISO 8601 last-modified instant, UTC." },
  ],
};

export function mapThemeRow(row: ThemeExportRow): CsvRecord {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    scope: row.scope,
    document_type: row.documentType,
    is_default: row.isDefault,
    is_system: row.isSystem,
    brand_asset_id: row.brandAssetId,
    layout_template_key: row.layoutTemplateKey,
    logo_placement: row.logoPlacement,
    configuration: jsonCell(row.configuration),
    footer_text: row.footerText,
    thank_you_note: row.thankYouNote,
    payment_terms_text: row.paymentTermsText,
    legal_disclaimer: row.legalDisclaimer,
    created_at: instant(row.createdAt),
    updated_at: instant(row.updatedAt),
  };
}

/* -------------------------------------------------------------------------- */
/* attachments                                                                */
/* -------------------------------------------------------------------------- */

export interface AttachmentExportRow {
  id: string;
  documentId: string | null;
  expenseId: string | null;
  kind: AttachmentKind;
  storagePath: string;
  originalFilename: string;
  mimeType: string;
  byteSize: number;
  checksum: string | null;
  sortOrder: number;
  createdAt: Date;
}

export const attachmentsDataset: ExportDataset = {
  id: "attachments",
  label: "Attachments",
  description:
    "Receipts and document images. The files are in assets/attachments/ inside the backup archive, named by storage_path.",
  sensitivity: "financial",
  downloadable: false,
  columns: [
    { name: "id", type: "uuid", description: "Attachment identifier." },
    { name: "document_id", type: "uuid", description: "References documents.id when the file hangs off a document." },
    { name: "expense_id", type: "uuid", description: "References expenses.id when the file is a receipt." },
    { name: "kind", type: "enum", values: ["image", "receipt", "file"], description: "What sort of file this is." },
    { name: "storage_path", type: "text", description: "Path inside assets/attachments/ in the backup archive." },
    { name: "original_filename", type: "text", description: "Filename as uploaded." },
    { name: "mime_type", type: "text", description: "Sniffed content type." },
    { name: "byte_size", type: "integer", description: "Size in bytes." },
    { name: "checksum", type: "text", description: "SHA-256 of the bytes." },
    { name: "sort_order", type: "integer", description: "Display order within its owner." },
    { name: "created_at", type: "timestamp", description: "ISO 8601 creation instant, UTC." },
  ],
};

export function mapAttachmentRow(row: AttachmentExportRow): CsvRecord {
  return {
    id: row.id,
    document_id: row.documentId,
    expense_id: row.expenseId,
    kind: row.kind,
    storage_path: row.storagePath,
    original_filename: row.originalFilename,
    mime_type: row.mimeType,
    byte_size: row.byteSize,
    checksum: row.checksum,
    sort_order: row.sortOrder,
    created_at: instant(row.createdAt),
  };
}

/* -------------------------------------------------------------------------- */
/* recurring invoices                                                         */
/* -------------------------------------------------------------------------- */

export interface RecurringExportRow {
  id: string;
  name: string;
  clientId: string;
  clientName: string | null;
  interval: RecurringInterval;
  intervalCount: number;
  startDate: string;
  nextRunDate: string;
  lastRunDate: string | null;
  endDate: string | null;
  maxOccurrences: number | null;
  occurrencesGenerated: number;
  isActive: boolean;
  autoSend: boolean;
  currency: string;
  dueInDays: number;
  notes: string | null;
  themeId: string | null;
  brandAssetId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export const recurringDataset: ExportDataset = {
  id: "recurring_invoices",
  label: "Recurring invoices",
  description: "Scheduled billing definitions and where each one has reached.",
  sensitivity: "financial",
  downloadable: false,
  columns: [
    { name: "id", type: "uuid", description: "Recurring definition identifier." },
    { name: "name", type: "text", description: "What the arrangement is called." },
    { name: "client_id", type: "uuid", description: "References clients.id." },
    { name: "client_name", type: "text", derived: true, description: "The billed client's name, joined in." },
    { name: "interval", type: "enum", values: ["weekly", "monthly", "quarterly", "yearly"], description: "Base billing interval." },
    { name: "interval_count", type: "integer", description: "Every N intervals; 2 with monthly means every two months." },
    { name: "start_date", type: "date", description: "First billing date, YYYY-MM-DD." },
    { name: "next_run_date", type: "date", description: "Next date an invoice will be generated." },
    { name: "last_run_date", type: "date", description: "Last date an invoice was generated." },
    { name: "end_date", type: "date", description: "Stop date, if any." },
    { name: "max_occurrences", type: "integer", description: "Stop after this many invoices, if set." },
    { name: "occurrences_generated", type: "integer", description: "How many invoices have been generated so far." },
    { name: "is_active", type: "boolean", description: "Whether the schedule is running." },
    { name: "auto_send", type: "boolean", description: "Whether generated invoices are sent automatically." },
    { name: "currency", type: "currency", description: "ISO 4217 code invoices are raised in." },
    { name: "due_in_days", type: "integer", description: "Payment terms applied to each generated invoice." },
    { name: "notes", type: "text", description: "Notes copied onto generated invoices." },
    { name: "theme_id", type: "uuid", description: "References themes.id." },
    { name: "brand_asset_id", type: "uuid", description: "References brand_assets.id." },
    { name: "created_at", type: "timestamp", description: "ISO 8601 creation instant, UTC." },
    { name: "updated_at", type: "timestamp", description: "ISO 8601 last-modified instant, UTC." },
  ],
};

export function mapRecurringRow(row: RecurringExportRow): CsvRecord {
  return {
    id: row.id,
    name: row.name,
    client_id: row.clientId,
    client_name: row.clientName,
    interval: row.interval,
    interval_count: row.intervalCount,
    start_date: row.startDate,
    next_run_date: row.nextRunDate,
    last_run_date: row.lastRunDate,
    end_date: row.endDate,
    max_occurrences: row.maxOccurrences,
    occurrences_generated: row.occurrencesGenerated,
    is_active: row.isActive,
    auto_send: row.autoSend,
    currency: row.currency,
    due_in_days: row.dueInDays,
    notes: row.notes,
    theme_id: row.themeId,
    brand_asset_id: row.brandAssetId,
    created_at: instant(row.createdAt),
    updated_at: instant(row.updatedAt),
  };
}

export interface RecurringLineExportRow {
  id: string;
  recurringInvoiceId: string;
  productId: string | null;
  description: string;
  quantity: string;
  unit: string | null;
  unitPrice: string;
  discountPercent: string;
  taxRatePercent: string;
  sortOrder: number;
}

export const recurringLinesDataset: ExportDataset = {
  id: "recurring_invoice_line_items",
  label: "Recurring invoice lines",
  description: "Template lines each recurring definition bills.",
  sensitivity: "financial",
  downloadable: false,
  columns: [
    { name: "id", type: "uuid", description: "Template line identifier." },
    { name: "recurring_invoice_id", type: "uuid", description: "References recurring_invoices.id." },
    { name: "product_id", type: "uuid", description: "Catalogue entry the line was seeded from." },
    { name: "description", type: "text", description: "Line description." },
    { name: "quantity", type: "decimal", description: "Quantity, up to six decimal places." },
    { name: "unit", type: "text", description: "Unit shown on the line." },
    { name: "unit_price", type: "decimal", description: "Unit price in MAJOR units." },
    { name: "discount_percent", type: "percent", description: "Line discount." },
    { name: "tax_rate_percent", type: "percent", description: "Line tax rate." },
    { name: "sort_order", type: "integer", description: "Position of the line, ascending." },
  ],
};

export function mapRecurringLineRow(row: RecurringLineExportRow): CsvRecord {
  return {
    id: row.id,
    recurring_invoice_id: row.recurringInvoiceId,
    product_id: row.productId,
    description: row.description,
    quantity: row.quantity,
    unit: row.unit,
    unit_price: row.unitPrice,
    discount_percent: row.discountPercent,
    tax_rate_percent: row.taxRatePercent,
    sort_order: row.sortOrder,
  };
}

/* -------------------------------------------------------------------------- */
/* numbering sequences, users, audit log                                      */
/* -------------------------------------------------------------------------- */

export interface NumberingExportRow {
  id: string;
  documentType: DocumentType;
  periodKey: string;
  lastValue: number;
  updatedAt: Date;
}

export const numberingDataset: ExportDataset = {
  id: "numbering_sequences",
  label: "Numbering sequences",
  description:
    "Where each document numbering sequence has reached. Restore these or the next issued number will collide with an existing one.",
  sensitivity: "records",
  downloadable: false,
  columns: [
    { name: "id", type: "uuid", description: "Sequence identifier." },
    { name: "document_type", type: "enum", values: DOCUMENT_TYPES, description: "Which document type the sequence numbers." },
    { name: "period_key", type: "text", description: '"all" for a never-resetting scheme, "2026" yearly, "2026-08" monthly.' },
    { name: "last_value", type: "integer", description: "The highest value allocated so far." },
    { name: "updated_at", type: "timestamp", description: "ISO 8601 last-allocation instant, UTC." },
  ],
};

export function mapNumberingRow(row: NumberingExportRow): CsvRecord {
  return {
    id: row.id,
    document_type: row.documentType,
    period_key: row.periodKey,
    last_value: row.lastValue,
    updated_at: instant(row.updatedAt),
  };
}

export interface UserExportRow {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  permissions: unknown;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
}

export const usersDataset: ExportDataset = {
  id: "users",
  label: "Users",
  description:
    "Who has access and with what role. Password hashes are deliberately NOT exported — a backup archive is not a credential store.",
  sensitivity: "records",
  downloadable: false,
  columns: [
    { name: "id", type: "uuid", description: "User identifier, referenced by created_by columns." },
    { name: "email", type: "text", description: "Sign-in address." },
    { name: "name", type: "text", description: "Display name." },
    { name: "role", type: "enum", values: ["owner", "team_member", "accountant"], description: "Base role." },
    { name: "permissions", type: "json", description: "Per-user permission overrides, JSON object. Team members only." },
    { name: "is_active", type: "boolean", description: "Deactivated users can sign in to nothing." },
    { name: "last_login_at", type: "timestamp", description: "ISO 8601 instant of the last sign-in, UTC." },
    { name: "created_at", type: "timestamp", description: "ISO 8601 creation instant, UTC." },
  ],
};

export function mapUserRow(row: UserExportRow): CsvRecord {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    permissions: jsonCell(row.permissions),
    is_active: row.isActive,
    last_login_at: instant(row.lastLoginAt),
    created_at: instant(row.createdAt),
  };
}

export interface AuditExportRow {
  id: string;
  entityType: string;
  entityId: string | null;
  userId: string | null;
  userEmail: string | null;
  action: AuditAction;
  summary: string | null;
  before: unknown;
  after: unknown;
  ipAddress: string | null;
  createdAt: Date;
}

export const auditDataset: ExportDataset = {
  id: "audit_log",
  label: "Audit trail",
  description: "Document changes and status transitions, with who made them.",
  sensitivity: "financial",
  downloadable: true,
  columns: [
    { name: "id", type: "uuid", description: "Entry identifier." },
    { name: "created_at", type: "timestamp", description: "When the change happened, ISO 8601 UTC." },
    { name: "entity_type", type: "text", description: 'Table the change was against — "documents", "payments", "settings".' },
    { name: "entity_id", type: "text", description: "Primary key of the changed row, as text." },
    { name: "action", type: "enum", values: ["created", "updated", "deleted", "status_changed", "sent", "viewed", "payment_recorded", "payment_deleted", "converted", "login", "logout"], description: "What sort of change it was." },
    { name: "summary", type: "text", description: "One-line description written for a person." },
    { name: "user_id", type: "uuid", description: "References users.id. Empty for system actions." },
    { name: "user_email", type: "text", derived: true, description: "The actor's email, joined in." },
    { name: "before", type: "json", description: "Changed columns before the change, JSON object." },
    { name: "after", type: "json", description: "Changed columns after the change, JSON object." },
    { name: "ip_address", type: "text", description: "Request IP where one was available." },
  ],
};

export function mapAuditRow(row: AuditExportRow): CsvRecord {
  return {
    id: row.id,
    created_at: instant(row.createdAt),
    entity_type: row.entityType,
    entity_id: row.entityId,
    action: row.action,
    summary: row.summary,
    user_id: row.userId,
    user_email: row.userEmail,
    before: jsonCell(row.before),
    after: jsonCell(row.after),
    ip_address: row.ipAddress,
  };
}

/* -------------------------------------------------------------------------- */
/* Registry                                                                   */
/* -------------------------------------------------------------------------- */

/** Every dataset, in the order they appear in a backup archive. */
export const EXPORT_DATASETS: readonly ExportDataset[] = [
  clientsDataset,
  productsDataset,
  documentsDataset,
  lineItemsDataset,
  paymentsDataset,
  expensesDataset,
  themesDataset,
  brandAssetsDataset,
  attachmentsDataset,
  recurringDataset,
  recurringLinesDataset,
  numberingDataset,
  usersDataset,
  auditDataset,
];

export const EXPORT_DATASETS_BY_ID: Readonly<Record<ExportDatasetId, ExportDataset>> =
  Object.fromEntries(EXPORT_DATASETS.map((dataset) => [dataset.id, dataset])) as Record<
    ExportDatasetId,
    ExportDataset
  >;

/** The datasets offered as their own download on `/exports`. */
export const DOWNLOADABLE_DATASETS: readonly ExportDataset[] = EXPORT_DATASETS.filter(
  (dataset) => dataset.downloadable,
);

/** Narrows an untrusted path segment to a dataset id. */
export function isExportDatasetId(value: unknown): value is ExportDatasetId {
  return typeof value === "string" && value in EXPORT_DATASETS_BY_ID;
}

/** Header row for a dataset, in declaration order. */
export function headerFor(dataset: ExportDataset): string[] {
  return dataset.columns.map((column) => column.name);
}

/** Projects a mapped record onto the dataset's declared columns, in order. */
export function projectRecord(dataset: ExportDataset, record: CsvRecord): CsvValue[] {
  return dataset.columns.map((column) => record[column.name] ?? null);
}
