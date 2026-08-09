import "server-only";

/**
 * Expense reads. Every helper opens with `requireExpenseAccess()` — hiding a
 * link is a courtesy, the guard is the control (see `src/lib/auth/rbac.ts`).
 *
 * Nothing here returns a filesystem path to a caller that renders HTML: the
 * receipt route reads `storagePath` from its own query and turns it into bytes,
 * and the list/detail projections deliberately leave it out.
 */

import { and, asc, desc, eq, gte, ilike, isNull, lte, or, sql, type SQL } from "drizzle-orm";

import { db } from "@/db/client";
import { clients, expenses, type PaymentMethod } from "@/db/schema";
import { currentBusinessId } from "@/lib/auth";

import { requireExpenseAccess } from "./access";
import { EXPENSES_PAGE_SIZE } from "./constants";
import type { ExpenseFilters } from "./filters";
import { resolvePeriod, type PeriodKey } from "./periods";
import { expenseTotalsFromRows, type ExpenseTotalsForPeriod } from "./totals";

/* -------------------------------------------------------------------------- */
/* Shared predicates                                                          */
/* -------------------------------------------------------------------------- */

/**
 * Escapes a user's search term so `%` and `_` are matched literally instead of
 * behaving as wildcards. Postgres' default LIKE escape character is backslash.
 */
function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

function periodConditions(from: string | null, to: string | null): SQL[] {
  const conditions: SQL[] = [];
  if (from) conditions.push(gte(expenses.expenseDate, from));
  if (to) conditions.push(lte(expenses.expenseDate, to));
  return conditions;
}

function filterConditions(filters: ExpenseFilters): SQL[] {
  const conditions = periodConditions(filters.period.from, filters.period.to);

  if (filters.uncategorised) {
    conditions.push(isNull(expenses.category));
  } else if (filters.category) {
    conditions.push(eq(expenses.category, filters.category));
  }

  if (filters.query) {
    const pattern = `%${escapeLikePattern(filters.query)}%`;
    const match = or(
      ilike(expenses.vendor, pattern),
      ilike(expenses.description, pattern),
      ilike(expenses.reference, pattern),
    );
    if (match) conditions.push(match);
  }

  return conditions;
}

function whereOf(conditions: SQL[]): SQL | undefined {
  return conditions.length > 0 ? and(...conditions) : undefined;
}

/**
 * Receipts per expense as a correlated subquery rather than a join plus
 * `group by`: the list needs one number per row, and a join would multiply the
 * rows it is trying to page through.
 */
/*
 * CORRELATED SUBQUERIES: qualify every column by hand.
 *
 * Drizzle renders a column reference inside a `sql` template *unqualified* —
 * `${payments.documentId}` becomes `"document_id"`, not `"payments"."document_id"`.
 * Inside a subquery that means both sides resolve against the inner table, so
 * `where ${payments.documentId} = ${documents.id}` compiles to
 * `where "document_id" = "id"`, compares `payments.document_id` to `payments.id`,
 * and silently returns 0 for every row. (`src/lib/clients/queries.ts` documents
 * the same trap on its document count.) The fix is raw, aliased SQL: the inner
 * table gets an alias, the outer table is named in full, and neither name can
 * be captured by the other.
 */
const receiptCountSql = sql<number>`(
  select count(*)::int
  from attachments att
  where att.expense_id = expenses.id
)`;

/* -------------------------------------------------------------------------- */
/* List                                                                       */
/* -------------------------------------------------------------------------- */

export interface ExpenseListRow {
  id: string;
  vendor: string;
  description: string | null;
  expenseDate: string;
  category: string | null;
  currency: string;
  amount: number;
  taxAmount: number;
  taxRatePercent: string | null;
  paymentMethod: PaymentMethod | null;
  reference: string | null;
  isBillable: boolean;
  clientId: string | null;
  clientName: string | null;
  receiptCount: number;
}

export interface ExpenseListPage {
  rows: ExpenseListRow[];
  /** Rows matching the filters, across every page. */
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

export async function listExpenses(filters: ExpenseFilters): Promise<ExpenseListPage> {
  const user = await requireExpenseAccess();

  const where = and(eq(expenses.businessId, user.businessId), ...filterConditions(filters));
  const offset = (filters.page - 1) * EXPENSES_PAGE_SIZE;

  const [rows, [totals]] = await Promise.all([
    db
      .select({
        id: expenses.id,
        vendor: expenses.vendor,
        description: expenses.description,
        expenseDate: expenses.expenseDate,
        category: expenses.category,
        currency: expenses.currency,
        amount: expenses.amount,
        taxAmount: expenses.taxAmount,
        taxRatePercent: expenses.taxRatePercent,
        paymentMethod: expenses.paymentMethod,
        reference: expenses.reference,
        isBillable: expenses.isBillable,
        clientId: expenses.clientId,
        clientName: clients.companyName,
        receiptCount: receiptCountSql,
      })
      .from(expenses)
      // Scoped on both sides of the join: `expenses.businessId` in `where`
      // already confines the rows, but a client can only ever have been
      // created for the same business, so this is belt-and-braces against a
      // stale cross-tenant clientId ever surfacing another business' name.
      .leftJoin(clients, and(eq(clients.id, expenses.clientId), eq(clients.businessId, user.businessId)))
      .where(where)
      // Newest first; `createdAt` then `id` keep the order total, so paging
      // never shows or skips a row because two share a date.
      .orderBy(desc(expenses.expenseDate), desc(expenses.createdAt), desc(expenses.id))
      .limit(EXPENSES_PAGE_SIZE)
      .offset(offset),
    db
      .select({ total: sql<string>`count(*)::text` })
      .from(expenses)
      .where(where),
  ]);

  const total = Number(totals?.total ?? "0");

  return {
    rows,
    total,
    page: filters.page,
    pageSize: EXPENSES_PAGE_SIZE,
    pageCount: Math.max(1, Math.ceil(total / EXPENSES_PAGE_SIZE)),
  };
}

/** Whether the ledger is empty at all — an empty *filter* result reads differently. */
export async function countAllExpenses(): Promise<number> {
  const user = await requireExpenseAccess();
  const [row] = await db
    .select({ total: sql<string>`count(*)::text` })
    .from(expenses)
    .where(eq(expenses.businessId, user.businessId));
  return Number(row?.total ?? "0");
}

/* -------------------------------------------------------------------------- */
/* Detail                                                                     */
/* -------------------------------------------------------------------------- */

export interface ExpenseReceipt {
  id: string;
  originalFilename: string;
  mimeType: string;
  byteSize: number;
  createdAt: Date;
}

export interface ExpenseDetail {
  id: string;
  vendor: string;
  description: string | null;
  expenseDate: string;
  category: string | null;
  currency: string;
  amount: number;
  taxAmount: number;
  taxRatePercent: string | null;
  paymentMethod: PaymentMethod | null;
  reference: string | null;
  notes: string | null;
  clientId: string | null;
  clientName: string | null;
  isBillable: boolean;
  createdByName: string | null;
  createdAt: Date;
  updatedAt: Date;
  receipts: ExpenseReceipt[];
}

export async function getExpenseById(id: string): Promise<ExpenseDetail | null> {
  const user = await requireExpenseAccess();

  const row = await db.query.expenses.findFirst({
    where: (expense, { and: both, eq: matches }) =>
      both(matches(expense.id, id), matches(expense.businessId, user.businessId)),
    with: {
      client: { columns: { id: true, companyName: true } },
      createdBy: { columns: { name: true } },
      attachments: {
        columns: {
          id: true,
          originalFilename: true,
          mimeType: true,
          byteSize: true,
          createdAt: true,
        },
        orderBy: (attachment, { asc: ascending }) => [
          ascending(attachment.sortOrder),
          ascending(attachment.createdAt),
        ],
      },
    },
  });

  if (!row) return null;

  return {
    id: row.id,
    vendor: row.vendor,
    description: row.description,
    expenseDate: row.expenseDate,
    category: row.category,
    currency: row.currency,
    amount: row.amount,
    taxAmount: row.taxAmount,
    taxRatePercent: row.taxRatePercent,
    paymentMethod: row.paymentMethod,
    reference: row.reference,
    notes: row.notes,
    clientId: row.clientId,
    clientName: row.client?.companyName ?? null,
    isBillable: row.isBillable,
    createdByName: row.createdBy?.name ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    receipts: row.attachments,
  };
}

/**
 * The stored file behind a receipt, for the download route only.
 *
 * Returns `storagePath` — the one projection in this module that does — and is
 * scoped to attachments that belong to an expense, so a document's image can
 * never be fetched through the expense route.
 */
export async function getExpenseReceiptForDownload(attachmentId: string): Promise<{
  id: string;
  expenseId: string;
  storagePath: string;
  originalFilename: string;
  mimeType: string;
  byteSize: number;
} | null> {
  const businessId = await currentBusinessId();
  if (!businessId) return null;

  const row = await db.query.attachments.findFirst({
    where: (attachment, { and: both, eq: matches, isNotNull }) =>
      both(
        matches(attachment.id, attachmentId),
        isNotNull(attachment.expenseId),
        matches(attachment.businessId, businessId),
      ),
    columns: {
      id: true,
      expenseId: true,
      storagePath: true,
      originalFilename: true,
      mimeType: true,
      byteSize: true,
    },
  });

  if (!row || !row.expenseId) return null;
  return { ...row, expenseId: row.expenseId };
}

/* -------------------------------------------------------------------------- */
/* Reference data                                                             */
/* -------------------------------------------------------------------------- */

export interface ExpenseCategoryCount {
  category: string;
  count: number;
}

/** Categories actually in use, for the filter select. */
export async function listExpenseCategories(): Promise<{
  categories: ExpenseCategoryCount[];
  uncategorisedCount: number;
}> {
  const user = await requireExpenseAccess();

  const rows = await db
    .select({
      category: expenses.category,
      count: sql<string>`count(*)::text`,
    })
    .from(expenses)
    .where(eq(expenses.businessId, user.businessId))
    .groupBy(expenses.category)
    .orderBy(asc(expenses.category));

  const categories: ExpenseCategoryCount[] = [];
  let uncategorisedCount = 0;

  for (const row of rows) {
    const count = Number(row.count);
    if (row.category === null || row.category.trim() === "") {
      uncategorisedCount += count;
    } else {
      categories.push({ category: row.category, count });
    }
  }

  return { categories, uncategorisedCount };
}

/** Active clients, for attributing a rebillable expense. */
export async function listClientsForExpenses(): Promise<{ id: string; companyName: string }[]> {
  const user = await requireExpenseAccess();

  return db
    .select({ id: clients.id, companyName: clients.companyName })
    .from(clients)
    .where(and(eq(clients.businessId, user.businessId), eq(clients.isArchived, false)))
    .orderBy(asc(clients.companyName));
}

/* -------------------------------------------------------------------------- */
/* Totals                                                                     */
/* -------------------------------------------------------------------------- */

export interface ExpenseTotalsOptions {
  /** A preset period. Ignored when `from`/`to` are supplied. */
  period?: PeriodKey;
  /** Inclusive calendar bounds, "YYYY-MM-DD". Either may be omitted. */
  from?: string | null;
  to?: string | null;
  /** "Today", for resolving a preset. Injected by tests and by the scheduler. */
  today?: string;
  category?: string | null;
  /** Restrict to rows with no category. */
  uncategorised?: boolean;
  currency?: string | null;
  clientId?: string | null;
  billableOnly?: boolean;
}

async function totalsFor(
  conditions: SQL[],
  period: { from: string | null; to: string | null },
): Promise<ExpenseTotalsForPeriod> {
  const rows = await db
    .select({
      currency: expenses.currency,
      // ::text because `sum(bigint)` is `numeric`, and the pure layer parses it
      // as an exact integer rather than letting a float near the value.
      netMinorUnits: sql<string>`coalesce(sum(${expenses.amount}), 0)::text`,
      taxMinorUnits: sql<string>`coalesce(sum(${expenses.taxAmount}), 0)::text`,
      count: sql<string>`count(*)::text`,
    })
    .from(expenses)
    .where(whereOf(conditions))
    .groupBy(expenses.currency);

  return expenseTotalsFromRows(rows, period);
}

/**
 * Expense totals for a period, as Money, grouped by currency.
 *
 * This is the entry point the reporting dashboard uses to compute net position:
 * revenue for the period minus `gross` (or `net`, for a VAT-registered view) of
 * the matching currency. It never mixes currencies — see `./totals.ts`.
 *
 * ```ts
 * const totals = await getExpenseTotalsForPeriod({ period: "this_quarter" });
 * const spent = totalsForCurrency(totals, "GBP").gross;
 * ```
 */
export async function getExpenseTotalsForPeriod(
  options: ExpenseTotalsOptions = {},
): Promise<ExpenseTotalsForPeriod> {
  const user = await requireExpenseAccess();

  const explicitBounds = options.from !== undefined || options.to !== undefined;
  const period = explicitBounds
    ? { from: options.from ?? null, to: options.to ?? null }
    : resolvePeriod(options.period ?? "this_year", { today: options.today });

  const conditions = [eq(expenses.businessId, user.businessId), ...periodConditions(period.from, period.to)];

  if (options.uncategorised) {
    conditions.push(isNull(expenses.category));
  } else if (options.category) {
    conditions.push(eq(expenses.category, options.category));
  }
  if (options.currency) conditions.push(eq(expenses.currency, options.currency));
  if (options.clientId) conditions.push(eq(expenses.clientId, options.clientId));
  if (options.billableOnly) conditions.push(eq(expenses.isBillable, true));

  return totalsFor(conditions, { from: period.from, to: period.to });
}

/** The same aggregate, for exactly the rows the list view is showing. */
export async function getExpenseTotalsForFilters(
  filters: ExpenseFilters,
): Promise<ExpenseTotalsForPeriod> {
  const user = await requireExpenseAccess();
  return totalsFor([eq(expenses.businessId, user.businessId), ...filterConditions(filters)], {
    from: filters.period.from,
    to: filters.period.to,
  });
}
