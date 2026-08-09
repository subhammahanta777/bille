/**
 * The renderer contract: which fields each document type shows.
 *
 * §4.4 names six document types and says they share "one line-item model". They
 * do not, however, share one *presentation*: a delivery note lists what was
 * shipped and deliberately carries no prices, because the person signing for
 * the goods on a loading bay has no business seeing the margin.
 *
 * The temptation is to solve that with a second template. This module is the
 * argument against it. There is one stored document, one line-item table and
 * one renderer; what differs per type is a **declarative field-visibility
 * record**. Adding a seventh type is then a row here, not a new template to
 * keep in sync with the other six — and the delivery note's missing prices are
 * a property of the type rather than a fact buried in a template's markup.
 *
 * Pure data. No database, no `server-only`: the PDF renderer, the on-screen
 * detail view and the editor all read the same record, on either side of the
 * server boundary.
 */

import type { DocumentType } from "@/lib/documents/types";

/** A column of the line-item table, in the order a document renders them. */
export type LineColumn =
  | "description"
  | "quantity"
  | "unit"
  | "unitPrice"
  | "discountPercent"
  | "taxRatePercent"
  | "lineTotal";

export const ALL_LINE_COLUMNS: readonly LineColumn[] = [
  "description",
  "quantity",
  "unit",
  "unitPrice",
  "discountPercent",
  "taxRatePercent",
  "lineTotal",
];

/** Human column headings, so six renderers cannot spell "Disc %" six ways. */
export const LINE_COLUMN_LABELS: Record<LineColumn, string> = {
  description: "Description",
  quantity: "Qty",
  unit: "Unit",
  unitPrice: "Unit price",
  discountPercent: "Disc %",
  taxRatePercent: "Tax %",
  lineTotal: "Amount",
};

export interface DocumentFieldVisibility {
  /** Line-item columns to render, in order. Never empty. */
  lineColumns: readonly LineColumn[];
  /**
   * Whether this type carries money at all. `false` for a delivery note, and
   * the single flag a renderer should branch on before drawing any amount.
   */
  showMoney: boolean;
  /** The subtotal / discount / net / total block. */
  showTotals: boolean;
  /** The per-rate VAT breakdown table. */
  showTaxBreakdown: boolean;
  showDueDate: boolean;
  showDeliveryDate: boolean;
  /** Bank details and "how to pay" wording. */
  showPaymentInstructions: boolean;
  /** The received-payments ledger and the outstanding balance. */
  showPaymentLedger: boolean;
  /** The "deposit requested" line. */
  showDeposit: boolean;
  /** A goods-received signature block. */
  showSignatureBlock: boolean;
  /**
   * Which way the amounts point. A credit note stores negative totals, so a
   * renderer may choose to show them as positive under a "Credit" heading
   * rather than printing a page of minus signs.
   */
  amountSign: "positive" | "negative";
  /** Who the document is addressed to — a purchase order goes to a supplier. */
  counterpartyLabel: string;
  /** What the date at the top of the page is called on this type. */
  issueDateLabel: string;
  /** What the second date is called, when `showDueDate` is true. */
  dueDateLabel: string;
}

const PRICED_COLUMNS: readonly LineColumn[] = [
  "description",
  "quantity",
  "unit",
  "unitPrice",
  "discountPercent",
  "taxRatePercent",
  "lineTotal",
];

/** Description, quantity and unit — everything a delivery note is allowed. */
const UNPRICED_COLUMNS: readonly LineColumn[] = ["description", "quantity", "unit"];

export const DOCUMENT_FIELD_VISIBILITY: Record<DocumentType, DocumentFieldVisibility> = {
  invoice: {
    lineColumns: PRICED_COLUMNS,
    showMoney: true,
    showTotals: true,
    showTaxBreakdown: true,
    showDueDate: true,
    showDeliveryDate: true,
    showPaymentInstructions: true,
    showPaymentLedger: true,
    showDeposit: true,
    showSignatureBlock: false,
    amountSign: "positive",
    counterpartyLabel: "Bill to",
    issueDateLabel: "Invoice date",
    dueDateLabel: "Due date",
  },

  estimate: {
    lineColumns: PRICED_COLUMNS,
    showMoney: true,
    showTotals: true,
    showTaxBreakdown: true,
    // An estimate's second date is how long the quote stands for, not a debt.
    showDueDate: true,
    showDeliveryDate: false,
    showPaymentInstructions: false,
    showPaymentLedger: false,
    showDeposit: true,
    showSignatureBlock: true,
    amountSign: "positive",
    counterpartyLabel: "Prepared for",
    issueDateLabel: "Estimate date",
    dueDateLabel: "Valid until",
  },

  /*
   * A pro forma is a request for payment before the goods or the invoice
   * exist: it is priced and payable, but it is not a tax invoice and so
   * carries no VAT-reclaim breakdown and takes no payment ledger of its own —
   * the money lands against the invoice that follows it.
   */
  pro_forma: {
    lineColumns: PRICED_COLUMNS,
    showMoney: true,
    showTotals: true,
    showTaxBreakdown: true,
    showDueDate: true,
    showDeliveryDate: true,
    showPaymentInstructions: true,
    showPaymentLedger: false,
    showDeposit: true,
    showSignatureBlock: false,
    amountSign: "positive",
    counterpartyLabel: "Prepared for",
    issueDateLabel: "Issued",
    dueDateLabel: "Payable by",
  },

  /*
   * A purchase order is the one type that points outwards: it is what this
   * business is buying, so the counterparty is a supplier and nothing about
   * payment collection applies.
   */
  purchase_order: {
    lineColumns: PRICED_COLUMNS,
    showMoney: true,
    showTotals: true,
    showTaxBreakdown: false,
    showDueDate: false,
    showDeliveryDate: true,
    showPaymentInstructions: false,
    showPaymentLedger: false,
    showDeposit: false,
    showSignatureBlock: true,
    amountSign: "positive",
    counterpartyLabel: "Supplier",
    issueDateLabel: "Order date",
    dueDateLabel: "Required by",
  },

  /*
   * The delivery note. Prices are withheld here and nowhere else, which is
   * exactly why this is a field-visibility record and not a template fork:
   * the note is the same document as the invoice with three columns turned
   * off.
   */
  delivery_note: {
    lineColumns: UNPRICED_COLUMNS,
    showMoney: false,
    showTotals: false,
    showTaxBreakdown: false,
    showDueDate: false,
    showDeliveryDate: true,
    showPaymentInstructions: false,
    showPaymentLedger: false,
    showDeposit: false,
    showSignatureBlock: true,
    amountSign: "positive",
    counterpartyLabel: "Deliver to",
    issueDateLabel: "Note date",
    dueDateLabel: "Delivery date",
  },

  credit_note: {
    lineColumns: PRICED_COLUMNS,
    showMoney: true,
    showTotals: true,
    showTaxBreakdown: true,
    showDueDate: false,
    showDeliveryDate: false,
    showPaymentInstructions: false,
    // The ledger on a credit note shows what has been set against an invoice.
    showPaymentLedger: true,
    showDeposit: false,
    showSignatureBlock: false,
    amountSign: "negative",
    counterpartyLabel: "Credit to",
    issueDateLabel: "Credit date",
    dueDateLabel: "Due date",
  },
};

export function fieldVisibilityFor(documentType: DocumentType): DocumentFieldVisibility {
  return DOCUMENT_FIELD_VISIBILITY[documentType];
}

/** Does this type print the given line-item column? */
export function showsLineColumn(documentType: DocumentType, column: LineColumn): boolean {
  return DOCUMENT_FIELD_VISIBILITY[documentType].lineColumns.includes(column);
}

/**
 * The columns that carry money. A renderer that wants to assert "this type
 * shows no prices" can check this is empty rather than enumerating three flags.
 */
export const MONETARY_LINE_COLUMNS: readonly LineColumn[] = [
  "unitPrice",
  "discountPercent",
  "lineTotal",
];
