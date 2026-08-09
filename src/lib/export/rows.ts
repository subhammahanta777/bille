import "server-only";

/**
 * The reads behind every export: one paged, ordered cursor per dataset in
 * `datasets.ts`.
 *
 * Three rules run through the whole module, and every exported generator
 * follows all three:
 *
 * **RBAC at the data layer, before the first row.** `requirePermission
 * ("export_data")` is the *first* thing each generator does, ahead of any
 * query. §6 draws the line as "accountants may export, team members may not
 * export financial data" — `export_data` is granted to the owner and the
 * accountant and withheld from `team_member` (see
 * `src/lib/auth/permissions.ts`), so a hand-crafted request to a download
 * route fails exactly the way the missing button on the export screen implies
 * it should. `rows.test.ts` proves the ordering: when the guard rejects, the
 * database is never touched.
 *
 * **Tenant scoping on every query, not just the guard.** An export is
 * bulk-by-definition — the one place in the app where "forgot a `WHERE
 * business_id = ...`" leaks every other tenant's data in one file, not one
 * row. `requireExportAccess()` hands back the caller's `businessId` and every
 * generator below filters on it directly, or (for `document_line_items` and
 * `recurring_invoice_line_items`, which carry no `business_id` of their own)
 * by joining to the parent row and filtering on *its* `business_id`.
 *
 * **Bounded memory, not a bounded dataset.** Every generator pages through its
 * table with `LIMIT`/`OFFSET` in fixed-size batches rather than selecting the
 * whole thing, so streaming a table with a million rows costs one batch of
 * memory, not the table. `ponytail:` `OFFSET` pagination re-scans skipped rows
 * as the offset grows, which is fine at the row counts a self-hosted
 * install produces; if a table grows into the hundreds of thousands, switch
 * to keyset pagination on `(created_at, id)` instead of raising the batch size.
 */

import { asc, eq, sql } from "drizzle-orm";

import { db } from "@/db/client";
import {
  attachments,
  auditLog,
  brandAssets,
  clients,
  documentLineItems,
  documents,
  expenses,
  numberingSequences,
  payments,
  products,
  recurringInvoiceLineItems,
  recurringInvoices,
  themes,
  users,
} from "@/db/schema";
import { requirePermission } from "@/lib/auth/rbac";

import {
  mapAttachmentRow,
  mapAuditRow,
  mapBrandAssetRow,
  mapClientRow,
  mapDocumentRow,
  mapExpenseRow,
  mapLineItemRow,
  mapNumberingRow,
  mapPaymentRow,
  mapProductRow,
  mapRecurringLineRow,
  mapRecurringRow,
  mapThemeRow,
  mapUserRow,
  type CsvRecord,
} from "./datasets";

const BATCH_SIZE = 500;

/**
 * Runs `fetchPage` with growing offsets until it returns fewer than
 * `BATCH_SIZE` rows, mapping and yielding each one as it arrives.
 */
async function* paginate<Row, Out>(
  fetchPage: (offset: number) => Promise<Row[]>,
  mapRow: (row: Row) => Out,
): AsyncGenerator<Out> {
  let offset = 0;
  for (;;) {
    const page = await fetchPage(offset);
    for (const row of page) yield mapRow(row);
    if (page.length < BATCH_SIZE) return;
    offset += BATCH_SIZE;
  }
}

/**
 * The one guard every generator below opens with. Exported so a route handler
 * can await it directly — before building a `Response` — and turn a denial
 * into a clean 403 instead of a stream that starts, then throws mid-body.
 *
 * Returns the caller's `businessId` so every generator can scope its own
 * queries to it — an export is bulk-by-definition, so the tenant filter has
 * to be on every single query below, not just the permission gate.
 */
export async function requireExportAccess(): Promise<string> {
  const user = await requirePermission("export_data");
  return user.businessId;
}

/* -------------------------------------------------------------------------- */
/* clients, products — no joins, the table row already is the export row      */
/* -------------------------------------------------------------------------- */

export async function* clientRows(): AsyncGenerator<CsvRecord> {
  const businessId = await requireExportAccess();
  yield* paginate(
    (offset) =>
      db
        .select()
        .from(clients)
        .where(eq(clients.businessId, businessId))
        .orderBy(asc(clients.createdAt), asc(clients.id))
        .limit(BATCH_SIZE)
        .offset(offset),
    mapClientRow,
  );
}

export async function* productRows(): AsyncGenerator<CsvRecord> {
  const businessId = await requireExportAccess();
  yield* paginate(
    (offset) =>
      db
        .select()
        .from(products)
        .where(eq(products.businessId, businessId))
        .orderBy(asc(products.createdAt), asc(products.id))
        .limit(BATCH_SIZE)
        .offset(offset),
    mapProductRow,
  );
}

/* -------------------------------------------------------------------------- */
/* documents — client name joined in, paid amount by correlated subquery      */
/* -------------------------------------------------------------------------- */

/**
 * Sum of payments per document. Written exactly like the equivalent in
 * `src/lib/documents/queries.ts` — see that file's comment on why the inner
 * table needs an explicit alias: an unqualified column inside a `sql`
 * subquery template resolves against the *inner* table on both sides, and
 * silently returns zero for every row.
 */
const paidAmountSql = sql<number | string>`(
  select coalesce(sum(pay.amount), 0)::bigint
  from payments pay
  where pay.document_id = documents.id
)`;

export async function* documentRows(): AsyncGenerator<CsvRecord> {
  const businessId = await requireExportAccess();
  yield* paginate(
    (offset) =>
      db
        .select({
          document: documents,
          clientName: clients.companyName,
          paidAmount: paidAmountSql,
        })
        .from(documents)
        .leftJoin(clients, eq(clients.id, documents.clientId))
        .where(eq(documents.businessId, businessId))
        .orderBy(asc(documents.createdAt), asc(documents.id))
        .limit(BATCH_SIZE)
        .offset(offset),
    (row) =>
      mapDocumentRow({
        ...row.document,
        clientName: row.clientName,
        paidAmount: Number(row.paidAmount),
      }),
  );
}

/* -------------------------------------------------------------------------- */
/* document line items — document number/type joined in                      */
/* -------------------------------------------------------------------------- */

export async function* lineItemRows(): AsyncGenerator<CsvRecord> {
  const businessId = await requireExportAccess();
  yield* paginate(
    (offset) =>
      db
        .select({
          line: documentLineItems,
          documentNumber: documents.number,
          documentType: documents.documentType,
        })
        .from(documentLineItems)
        .innerJoin(documents, eq(documents.id, documentLineItems.documentId))
        .where(eq(documents.businessId, businessId))
        .orderBy(asc(documentLineItems.createdAt), asc(documentLineItems.id))
        .limit(BATCH_SIZE)
        .offset(offset),
    (row) =>
      mapLineItemRow({
        ...row.line,
        documentNumber: row.documentNumber,
        documentType: row.documentType,
      }),
  );
}

/* -------------------------------------------------------------------------- */
/* payments — document number and client name joined in                      */
/* -------------------------------------------------------------------------- */

export async function* paymentRows(): AsyncGenerator<CsvRecord> {
  const businessId = await requireExportAccess();
  yield* paginate(
    (offset) =>
      db
        .select({
          payment: payments,
          documentNumber: documents.number,
          clientName: clients.companyName,
        })
        .from(payments)
        .leftJoin(documents, eq(documents.id, payments.documentId))
        .leftJoin(clients, eq(clients.id, documents.clientId))
        .where(eq(payments.businessId, businessId))
        .orderBy(asc(payments.createdAt), asc(payments.id))
        .limit(BATCH_SIZE)
        .offset(offset),
    (row) =>
      mapPaymentRow({
        ...row.payment,
        documentNumber: row.documentNumber,
        clientName: row.clientName,
      }),
  );
}

/* -------------------------------------------------------------------------- */
/* expenses — client name joined in                                          */
/* -------------------------------------------------------------------------- */

export async function* expenseRows(): AsyncGenerator<CsvRecord> {
  const businessId = await requireExportAccess();
  yield* paginate(
    (offset) =>
      db
        .select({
          expense: expenses,
          clientName: clients.companyName,
        })
        .from(expenses)
        .leftJoin(clients, eq(clients.id, expenses.clientId))
        .where(eq(expenses.businessId, businessId))
        .orderBy(asc(expenses.createdAt), asc(expenses.id))
        .limit(BATCH_SIZE)
        .offset(offset),
    (row) => mapExpenseRow({ ...row.expense, clientName: row.clientName }),
  );
}

/* -------------------------------------------------------------------------- */
/* themes, brand assets — branding (§5.1.4)                                  */
/* -------------------------------------------------------------------------- */

/** The theme's palette, typography and visibility flags, as one JSON blob. */
function themeConfiguration(row: typeof themes.$inferSelect): Record<string, unknown> {
  return {
    primaryColor: row.primaryColor,
    secondaryColor: row.secondaryColor,
    textColor: row.textColor,
    mutedTextColor: row.mutedTextColor,
    backgroundColor: row.backgroundColor,
    borderColor: row.borderColor,
    tableHeaderBackgroundColor: row.tableHeaderBackgroundColor,
    tableHeaderTextColor: row.tableHeaderTextColor,
    totalsHighlightColor: row.totalsHighlightColor,
    headingFontFamily: row.headingFontFamily,
    bodyFontFamily: row.bodyFontFamily,
    baseFontSizePt: row.baseFontSizePt,
    headingFontSizePt: row.headingFontSizePt,
    lineHeight: row.lineHeight,
    labelOverrides: row.labelOverrides,
    show: {
      logo: row.showLogo,
      deliveryDate: row.showDeliveryDate,
      dueDate: row.showDueDate,
      unitColumn: row.showUnitColumn,
      quantityColumn: row.showQuantityColumn,
      discountColumn: row.showDiscountColumn,
      taxColumn: row.showTaxColumn,
      lineNumbers: row.showLineNumbers,
      taxBreakdown: row.showTaxBreakdown,
      depositRow: row.showDepositRow,
      notes: row.showNotes,
      paymentInstructions: row.showPaymentInstructions,
      bankDetails: row.showBankDetails,
      clientTaxNumber: row.showClientTaxNumber,
      signatureBlock: row.showSignatureBlock,
      pageNumbers: row.showPageNumbers,
    },
  };
}

export async function* themeRows(): AsyncGenerator<CsvRecord> {
  const businessId = await requireExportAccess();
  yield* paginate(
    (offset) =>
      db
        .select()
        .from(themes)
        .where(eq(themes.businessId, businessId))
        .orderBy(asc(themes.createdAt), asc(themes.id))
        .limit(BATCH_SIZE)
        .offset(offset),
    (row) => mapThemeRow({ ...row, configuration: themeConfiguration(row) }),
  );
}

export async function* brandAssetRows(): AsyncGenerator<CsvRecord> {
  const businessId = await requireExportAccess();
  yield* paginate(
    (offset) =>
      db
        .select()
        .from(brandAssets)
        .where(eq(brandAssets.businessId, businessId))
        .orderBy(asc(brandAssets.createdAt), asc(brandAssets.id))
        .limit(BATCH_SIZE)
        .offset(offset),
    mapBrandAssetRow,
  );
}

/* -------------------------------------------------------------------------- */
/* attachments                                                                */
/* -------------------------------------------------------------------------- */

export async function* attachmentRows(): AsyncGenerator<CsvRecord> {
  const businessId = await requireExportAccess();
  yield* paginate(
    (offset) =>
      db
        .select()
        .from(attachments)
        .where(eq(attachments.businessId, businessId))
        .orderBy(asc(attachments.createdAt), asc(attachments.id))
        .limit(BATCH_SIZE)
        .offset(offset),
    mapAttachmentRow,
  );
}

/* -------------------------------------------------------------------------- */
/* recurring invoices and their template lines                               */
/* -------------------------------------------------------------------------- */

export async function* recurringRows(): AsyncGenerator<CsvRecord> {
  const businessId = await requireExportAccess();
  yield* paginate(
    (offset) =>
      db
        .select({
          recurring: recurringInvoices,
          clientName: clients.companyName,
        })
        .from(recurringInvoices)
        .leftJoin(clients, eq(clients.id, recurringInvoices.clientId))
        .where(eq(recurringInvoices.businessId, businessId))
        .orderBy(asc(recurringInvoices.createdAt), asc(recurringInvoices.id))
        .limit(BATCH_SIZE)
        .offset(offset),
    (row) => mapRecurringRow({ ...row.recurring, clientName: row.clientName }),
  );
}

/** `recurring_invoice_line_items` has no `business_id` of its own — scoped via its parent. */
export async function* recurringLineRows(): AsyncGenerator<CsvRecord> {
  const businessId = await requireExportAccess();
  yield* paginate(
    (offset) =>
      db
        .select({ line: recurringInvoiceLineItems })
        .from(recurringInvoiceLineItems)
        .innerJoin(
          recurringInvoices,
          eq(recurringInvoices.id, recurringInvoiceLineItems.recurringInvoiceId),
        )
        .where(eq(recurringInvoices.businessId, businessId))
        .orderBy(asc(recurringInvoiceLineItems.createdAt), asc(recurringInvoiceLineItems.id))
        .limit(BATCH_SIZE)
        .offset(offset),
    (row) => mapRecurringLineRow(row.line),
  );
}

/* -------------------------------------------------------------------------- */
/* numbering sequences, users, audit log                                     */
/* -------------------------------------------------------------------------- */

export async function* numberingRows(): AsyncGenerator<CsvRecord> {
  const businessId = await requireExportAccess();
  yield* paginate(
    (offset) =>
      db
        .select()
        .from(numberingSequences)
        .where(eq(numberingSequences.businessId, businessId))
        .orderBy(asc(numberingSequences.createdAt), asc(numberingSequences.id))
        .limit(BATCH_SIZE)
        .offset(offset),
    mapNumberingRow,
  );
}

/** Never includes `hashed_password` — `mapUserRow` does not read it. */
export async function* userRows(): AsyncGenerator<CsvRecord> {
  const businessId = await requireExportAccess();
  yield* paginate(
    (offset) =>
      db
        .select()
        .from(users)
        .where(eq(users.businessId, businessId))
        .orderBy(asc(users.createdAt), asc(users.id))
        .limit(BATCH_SIZE)
        .offset(offset),
    mapUserRow,
  );
}

export async function* auditRows(): AsyncGenerator<CsvRecord> {
  const businessId = await requireExportAccess();
  yield* paginate(
    (offset) =>
      db
        .select({
          entry: auditLog,
          userEmail: users.email,
        })
        .from(auditLog)
        .leftJoin(users, eq(users.id, auditLog.userId))
        .where(eq(auditLog.businessId, businessId))
        .orderBy(asc(auditLog.createdAt), asc(auditLog.id))
        .limit(BATCH_SIZE)
        .offset(offset),
    (row) => mapAuditRow({ ...row.entry, userEmail: row.userEmail }),
  );
}

/* -------------------------------------------------------------------------- */
/* Registry                                                                   */
/* -------------------------------------------------------------------------- */

/** Every dataset's row generator, keyed exactly like `EXPORT_DATASETS_BY_ID`. */
export const EXPORT_ROW_SOURCES = {
  clients: clientRows,
  products: productRows,
  documents: documentRows,
  document_line_items: lineItemRows,
  payments: paymentRows,
  expenses: expenseRows,
  themes: themeRows,
  brand_assets: brandAssetRows,
  attachments: attachmentRows,
  recurring_invoices: recurringRows,
  recurring_invoice_line_items: recurringLineRows,
  numbering_sequences: numberingRows,
  users: userRows,
  audit_log: auditRows,
} as const;
