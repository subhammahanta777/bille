import "server-only";

/**
 * The aggregates behind the dashboard (§4.1) and the reporting surface.
 *
 * Everything here is derived from rows the application already stores — there
 * is no summary table, and no figure is written down twice. The cost of that is
 * a scan per period; the benefit is that a corrected invoice is reflected
 * immediately and no rebuild job can leave the dashboard lying.
 *
 * **All addition goes through `src/lib/money`.** Postgres could `sum()` the
 * minor-unit columns, but the moment a second currency appears that sum is a
 * confidently wrong number. The money engine refuses to add GBP to EUR, so the
 * totals are reported per currency and the refusal is the feature.
 */

import { and, asc, desc, eq, gte, inArray, lte, ne, sql } from "drizzle-orm";

import { db } from "@/db/client";
import { clients, documents, expenses, recurringInvoices } from "@/db/schema";
import { requirePermission } from "@/lib/auth/rbac";
import { add, money, subtract, zero, type Money } from "@/lib/money/money";

import { UNISSUED_STATUSES } from "@/lib/documents/queries";
import { todayIso, type DocumentStatus } from "@/lib/documents/types";

/* -------------------------------------------------------------------------- */
/* Periods                                                                    */
/* -------------------------------------------------------------------------- */

export interface Period {
  key: string;
  label: string;
  from: string;
  to: string;
}

/** The calendar year `year` runs 1 January to 31 December. */
export function yearPeriod(year: number): Period {
  return {
    key: String(year),
    label: String(year),
    from: `${year}-01-01`,
    to: `${year}-12-31`,
  };
}

export function currentYear(): number {
  return new Date().getUTCFullYear();
}

/**
 * The period a `?period=` value names. §4.1 asks for a time-period filter and
 * calls out "the current year" specifically, so the vocabulary is the current
 * year, the previous years the data actually spans, and "all".
 */
export function resolvePeriod(value: string | undefined | null): Period {
  const year = currentYear();
  if (value === "all") {
    return { key: "all", label: "All time", from: "1900-01-01", to: "9999-12-31" };
  }
  if (value === "quarter") {
    const now = new Date();
    const quarter = Math.floor(now.getUTCMonth() / 3);
    const startMonth = quarter * 3 + 1;
    const endMonth = startMonth + 2;
    const endDay = new Date(Date.UTC(now.getUTCFullYear(), endMonth, 0)).getUTCDate();
    return {
      key: "quarter",
      label: `Q${quarter + 1} ${now.getUTCFullYear()}`,
      from: `${now.getUTCFullYear()}-${String(startMonth).padStart(2, "0")}-01`,
      to: `${now.getUTCFullYear()}-${String(endMonth).padStart(2, "0")}-${String(endDay).padStart(2, "0")}`,
    };
  }
  if (value && /^\d{4}$/.test(value)) return yearPeriod(Number(value));
  return yearPeriod(year);
}

/* -------------------------------------------------------------------------- */
/* Dashboard                                                                  */
/* -------------------------------------------------------------------------- */

export interface CurrencySummary {
  currency: string;
  /** Everything issued in the period (drafts, cancellations and declines excluded). */
  invoiced: Money;
  /** Received against those documents. */
  paid: Money;
  /** Issued and still owed. */
  outstanding: Money;
  /** The part of `outstanding` that is past its due date. */
  overdue: Money;
}

export interface DashboardSummary {
  period: Period;
  byCurrency: CurrencySummary[];
  counts: {
    total: number;
    draft: number;
    issued: number;
    paid: number;
    unpaid: number;
    overdue: number;
  };
}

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
const paidPerDocument = sql<number>`(
  select coalesce(sum(pay.amount), 0)::bigint
  from payments pay
  where pay.document_id = documents.id
)`;

/**
 * The headline figures: total invoiced, paid, outstanding and overdue for the
 * period, plus the document counts §4.1 asks for.
 */
export async function getDashboardSummary(period: Period): Promise<DashboardSummary> {
  const user = await requirePermission("view_financials");

  const rows = await db
    .select({
      status: documents.status,
      currency: documents.currency,
      totalAmount: documents.totalAmount,
      dueDate: documents.dueDate,
      paidAmount: paidPerDocument,
    })
    .from(documents)
    .where(
      and(
        eq(documents.businessId, user.businessId),
        inArray(documents.documentType, ["invoice", "credit_note"]),
        gte(documents.issueDate, period.from),
        lte(documents.issueDate, period.to),
      ),
    );

  const today = todayIso();
  const byCurrency = new Map<string, CurrencySummary>();
  const counts = { total: 0, draft: 0, issued: 0, paid: 0, unpaid: 0, overdue: 0 };

  for (const row of rows) {
    counts.total += 1;
    if (row.status === "draft") counts.draft += 1;
    if (row.status === "paid") counts.paid += 1;
    if (row.status === "unpaid" || row.status === "sent") counts.unpaid += 1;
    if (row.status === "overdue") counts.overdue += 1;
    if (!UNISSUED_STATUSES.includes(row.status)) counts.issued += 1;

    const currency = row.currency;
    const entry =
      byCurrency.get(currency) ??
      {
        currency,
        invoiced: zero(currency),
        paid: zero(currency),
        outstanding: zero(currency),
        overdue: zero(currency),
      };

    if (!UNISSUED_STATUSES.includes(row.status)) {
      const total = money(row.totalAmount, currency);
      const received = money(Number(row.paidAmount), currency);
      const balance = subtract(total, received);

      entry.invoiced = add(entry.invoiced, total);
      entry.paid = add(entry.paid, received);

      if (row.status !== "paid" && balance.amount > 0) {
        entry.outstanding = add(entry.outstanding, balance);
        if (row.dueDate && row.dueDate < today) {
          entry.overdue = add(entry.overdue, balance);
        }
      }
    }

    byCurrency.set(currency, entry);
  }

  return {
    period,
    byCurrency: [...byCurrency.values()].sort((a, b) => a.currency.localeCompare(b.currency)),
    counts,
  };
}

/* -------------------------------------------------------------------------- */
/* Revenue over time                                                          */
/* -------------------------------------------------------------------------- */

export interface MonthlyRevenueRow {
  /** "2026-04". */
  month: string;
  label: string;
  invoiced: Money;
  paid: Money;
}

/**
 * Revenue by calendar month for one currency — the "revenue over time" visual
 * §4.1 asks for. One currency per call because a chart that stacks GBP on EUR
 * is a lie with axes.
 */
export async function getMonthlyRevenue(
  period: Period,
  currency: string,
): Promise<MonthlyRevenueRow[]> {
  const user = await requirePermission("view_financials");

  const rows = await db
    .select({
      month: sql<string>`to_char(${documents.issueDate}, 'YYYY-MM')`,
      status: documents.status,
      totalAmount: documents.totalAmount,
      paidAmount: paidPerDocument,
    })
    .from(documents)
    .where(
      and(
        eq(documents.businessId, user.businessId),
        eq(documents.documentType, "invoice"),
        eq(documents.currency, currency),
        gte(documents.issueDate, period.from),
        lte(documents.issueDate, period.to),
      ),
    )
    .orderBy(asc(sql`to_char(${documents.issueDate}, 'YYYY-MM')`));

  const byMonth = new Map<string, MonthlyRevenueRow>();

  for (const row of rows) {
    if (UNISSUED_STATUSES.includes(row.status as DocumentStatus)) continue;

    const entry =
      byMonth.get(row.month) ??
      {
        month: row.month,
        label: monthLabel(row.month),
        invoiced: zero(currency),
        paid: zero(currency),
      };

    entry.invoiced = add(entry.invoiced, money(row.totalAmount, currency));
    entry.paid = add(entry.paid, money(Number(row.paidAmount), currency));
    byMonth.set(row.month, entry);
  }

  return [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month));
}

function monthLabel(month: string): string {
  const [year, monthPart] = month.split("-");
  const date = new Date(Date.UTC(Number(year), Number(monthPart) - 1, 1));
  return new Intl.DateTimeFormat("en-GB", {
    month: "short",
    year: "2-digit",
    timeZone: "UTC",
  }).format(date);
}

/* -------------------------------------------------------------------------- */
/* Net position and tax                                                       */
/* -------------------------------------------------------------------------- */

export interface NetPositionRow {
  currency: string;
  /** Net of tax — the taxable base of everything issued. */
  revenueNet: Money;
  /** Tax charged to clients. */
  taxCollected: Money;
  /** Net of tax, from the expense ledger (§4.5 feeds reporting). */
  expensesNet: Money;
  /** Recoverable tax on expenses. */
  taxPaid: Money;
  /** `revenueNet − expensesNet`. */
  net: Money;
  /** `taxCollected − taxPaid` — what is owed to (or due back from) the taxman. */
  taxBalance: Money;
}

/** Revenue against expenses, per currency, so §4.5's "net position" is real. */
export async function getNetPosition(period: Period): Promise<NetPositionRow[]> {
  const user = await requirePermission("view_financials");

  const [documentRows, expenseRows] = await Promise.all([
    db
      .select({
        status: documents.status,
        currency: documents.currency,
        netTotalAmount: documents.netTotalAmount,
        taxTotalAmount: documents.taxTotalAmount,
      })
      .from(documents)
      .where(
        and(
          eq(documents.businessId, user.businessId),
          inArray(documents.documentType, ["invoice", "credit_note"]),
          gte(documents.issueDate, period.from),
          lte(documents.issueDate, period.to),
        ),
      ),
    db
      .select({
        currency: expenses.currency,
        amount: expenses.amount,
        taxAmount: expenses.taxAmount,
      })
      .from(expenses)
      .where(
        and(
          eq(expenses.businessId, user.businessId),
          gte(expenses.expenseDate, period.from),
          lte(expenses.expenseDate, period.to),
        ),
      ),
  ]);

  const byCurrency = new Map<string, NetPositionRow>();

  const entryFor = (currency: string): NetPositionRow => {
    const existing = byCurrency.get(currency);
    if (existing) return existing;
    const created: NetPositionRow = {
      currency,
      revenueNet: zero(currency),
      taxCollected: zero(currency),
      expensesNet: zero(currency),
      taxPaid: zero(currency),
      net: zero(currency),
      taxBalance: zero(currency),
    };
    byCurrency.set(currency, created);
    return created;
  };

  for (const row of documentRows) {
    if (UNISSUED_STATUSES.includes(row.status)) continue;
    const entry = entryFor(row.currency);
    entry.revenueNet = add(entry.revenueNet, money(row.netTotalAmount, row.currency));
    entry.taxCollected = add(entry.taxCollected, money(row.taxTotalAmount, row.currency));
  }

  for (const row of expenseRows) {
    const entry = entryFor(row.currency);
    entry.expensesNet = add(entry.expensesNet, money(row.amount, row.currency));
    entry.taxPaid = add(entry.taxPaid, money(row.taxAmount, row.currency));
  }

  for (const entry of byCurrency.values()) {
    entry.net = subtract(entry.revenueNet, entry.expensesNet);
    entry.taxBalance = subtract(entry.taxCollected, entry.taxPaid);
  }

  return [...byCurrency.values()].sort((a, b) => a.currency.localeCompare(b.currency));
}

/* -------------------------------------------------------------------------- */
/* Client breakdown                                                           */
/* -------------------------------------------------------------------------- */

export interface ClientRevenueRow {
  clientId: string;
  clientName: string;
  currency: string;
  invoiced: Money;
  outstanding: Money;
  documentCount: number;
}

/** Who the money came from, biggest first. */
export async function getRevenueByClient(period: Period, limit = 10): Promise<ClientRevenueRow[]> {
  const user = await requirePermission("view_financials");

  const rows = await db
    .select({
      clientId: documents.clientId,
      clientName: clients.companyName,
      status: documents.status,
      currency: documents.currency,
      totalAmount: documents.totalAmount,
      paidAmount: paidPerDocument,
    })
    .from(documents)
    .innerJoin(clients, eq(clients.id, documents.clientId))
    .where(
      and(
        eq(documents.businessId, user.businessId),
        inArray(documents.documentType, ["invoice", "credit_note"]),
        gte(documents.issueDate, period.from),
        lte(documents.issueDate, period.to),
      ),
    );

  const byKey = new Map<string, ClientRevenueRow>();

  for (const row of rows) {
    if (!row.clientId) continue;
    if (UNISSUED_STATUSES.includes(row.status)) continue;

    const key = `${row.clientId}:${row.currency}`;
    const entry =
      byKey.get(key) ??
      {
        clientId: row.clientId,
        clientName: row.clientName,
        currency: row.currency,
        invoiced: zero(row.currency),
        outstanding: zero(row.currency),
        documentCount: 0,
      };

    const total = money(row.totalAmount, row.currency);
    const paid = money(Number(row.paidAmount), row.currency);

    entry.invoiced = add(entry.invoiced, total);
    entry.documentCount += 1;
    if (row.status !== "paid") {
      entry.outstanding = add(entry.outstanding, subtract(total, paid));
    }

    byKey.set(key, entry);
  }

  return [...byKey.values()]
    .sort((a, b) => b.invoiced.amount - a.invoiced.amount)
    .slice(0, limit);
}

/* -------------------------------------------------------------------------- */
/* Feeds                                                                      */
/* -------------------------------------------------------------------------- */

export interface DashboardDocumentRow {
  id: string;
  documentType: string;
  number: string | null;
  status: DocumentStatus;
  clientName: string | null;
  issueDate: string;
  dueDate: string | null;
  total: Money;
  balance: Money;
}

/** The most recent documents, for the dashboard's activity list. */
export async function getRecentDocuments(limit = 8): Promise<DashboardDocumentRow[]> {
  const user = await requirePermission("view_document");

  const rows = await db
    .select({
      id: documents.id,
      documentType: documents.documentType,
      number: documents.number,
      status: documents.status,
      clientName: clients.companyName,
      issueDate: documents.issueDate,
      dueDate: documents.dueDate,
      currency: documents.currency,
      totalAmount: documents.totalAmount,
      paidAmount: paidPerDocument,
    })
    .from(documents)
    .leftJoin(clients, eq(clients.id, documents.clientId))
    .where(eq(documents.businessId, user.businessId))
    .orderBy(desc(documents.issueDate), desc(documents.createdAt))
    .limit(limit);

  return rows.map((row) => {
    const total = money(row.totalAmount, row.currency);
    return {
      id: row.id,
      documentType: row.documentType,
      number: row.number,
      status: row.status,
      clientName: row.clientName,
      issueDate: row.issueDate,
      dueDate: row.dueDate,
      total,
      balance: subtract(total, money(Number(row.paidAmount), row.currency)),
    };
  });
}

/** Overdue invoices, oldest first — the list that needs chasing. */
export async function getOverdueDocuments(limit = 8): Promise<DashboardDocumentRow[]> {
  const user = await requirePermission("view_financials");

  const rows = await db
    .select({
      id: documents.id,
      documentType: documents.documentType,
      number: documents.number,
      status: documents.status,
      clientName: clients.companyName,
      issueDate: documents.issueDate,
      dueDate: documents.dueDate,
      currency: documents.currency,
      totalAmount: documents.totalAmount,
      paidAmount: paidPerDocument,
    })
    .from(documents)
    .leftJoin(clients, eq(clients.id, documents.clientId))
    .where(
      and(
        eq(documents.businessId, user.businessId),
        inArray(documents.status, ["sent", "unpaid", "overdue"]),
        ne(documents.documentType, "estimate"),
        lte(documents.dueDate, todayIso()),
      ),
    )
    .orderBy(asc(documents.dueDate))
    .limit(limit);

  return rows.map((row) => {
    const total = money(row.totalAmount, row.currency);
    return {
      id: row.id,
      documentType: row.documentType,
      number: row.number,
      status: row.status,
      clientName: row.clientName,
      issueDate: row.issueDate,
      dueDate: row.dueDate,
      total,
      balance: subtract(total, money(Number(row.paidAmount), row.currency)),
    };
  });
}

export interface UpcomingRecurringRow {
  id: string;
  name: string;
  clientName: string;
  nextRunDate: string;
  interval: string;
  intervalCount: number;
  autoSend: boolean;
}

/** The next scheduled recurring invoices (§4.3's "upcoming scheduled invoices"). */
export async function getUpcomingRecurring(limit = 5): Promise<UpcomingRecurringRow[]> {
  const user = await requirePermission("view_document");

  return db
    .select({
      id: recurringInvoices.id,
      name: recurringInvoices.name,
      clientName: clients.companyName,
      nextRunDate: recurringInvoices.nextRunDate,
      interval: recurringInvoices.interval,
      intervalCount: recurringInvoices.intervalCount,
      autoSend: recurringInvoices.autoSend,
    })
    .from(recurringInvoices)
    .innerJoin(clients, eq(clients.id, recurringInvoices.clientId))
    .where(and(eq(recurringInvoices.businessId, user.businessId), eq(recurringInvoices.isActive, true)))
    .orderBy(asc(recurringInvoices.nextRunDate))
    .limit(limit);
}

/** Which years the ledger actually covers, for the period picker. */
export async function listDocumentYears(): Promise<number[]> {
  const user = await requirePermission("view_document");

  const rows = await db
    .select({ year: sql<string>`distinct to_char(${documents.issueDate}, 'YYYY')` })
    .from(documents)
    .where(eq(documents.businessId, user.businessId))
    .orderBy(sql`1 desc`);

  const years = rows.map((row) => Number(row.year)).filter((year) => Number.isFinite(year));
  const thisYear = currentYear();
  return years.includes(thisYear) ? years : [thisYear, ...years];
}
