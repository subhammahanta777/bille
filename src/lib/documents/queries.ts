import "server-only";

/**
 * Every read the document surfaces perform: the list views (§4.2, §4.4), the
 * document detail view, and the aggregates the dashboard and reports sit on.
 *
 * Two rules run through the whole module.
 *
 * **Authorisation at the data layer.** Every export opens with a guard from
 * `src/lib/auth/rbac.ts`. Reading documents needs `view_document`, which every
 * active role holds — including the accountant, whose entire job is to read
 * them — while creating, editing and sending are gated separately in
 * `./actions.ts`.
 *
 * **Money never leaves SQL as a total.** Postgres could `sum()` these columns,
 * but a sum of mixed currencies is a wrong number rendered confidently, and
 * nothing outside `src/lib/money` is allowed to add amounts. So rows come back
 * and the money engine adds them, per currency, refusing to mix.
 */

import { and, asc, count, desc, eq, gte, ilike, inArray, isNotNull, lte, ne, or, sql, type SQL } from "drizzle-orm";

import { db } from "@/db/client";
import {
  attachments,
  clients,
  documentLineItems,
  documents,
  payments,
  themes,
  users,
  type DocumentStatus,
  type DocumentType,
  type PaymentMethod,
  type StoredTaxBreakdownRow,
} from "@/db/schema";
import { currentBusinessId } from "@/lib/auth/session";
import { requirePermission } from "@/lib/auth/rbac";
import { add, money, subtract, zero, type Money } from "@/lib/money/money";

import {
  isUuid,
  todayIso,
  type DocumentFilter,
} from "./types";

/* -------------------------------------------------------------------------- */
/* Shared predicates                                                          */
/* -------------------------------------------------------------------------- */

/** Statuses that never count as issued business. */
export const UNISSUED_STATUSES: readonly DocumentStatus[] = ["draft", "cancelled", "declined"];

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

function filterCondition(filter: DocumentFilter): SQL | undefined {
  switch (filter) {
    case "draft":
      return eq(documents.status, "draft");
    case "paid":
      return inArray(documents.status, ["paid", "accepted"]);
    case "unpaid":
      return inArray(documents.status, ["sent", "unpaid", "overdue"]);
    case "overdue":
      return eq(documents.status, "overdue");
    case "sent":
      // An estimate that has gone out and is waiting on a decision.
      return eq(documents.status, "sent");
    case "accepted":
      return eq(documents.status, "accepted");
    case "declined":
      return eq(documents.status, "declined");
    default:
      return undefined;
  }
}

function searchCondition(search: string): SQL | undefined {
  const term = search.trim();
  if (term === "") return undefined;
  const pattern = `%${escapeLike(term)}%`;
  return or(
    ilike(documents.number, pattern),
    ilike(documents.reference, pattern),
    ilike(clients.companyName, pattern),
  );
}

/* -------------------------------------------------------------------------- */
/* Overdue derivation                                                         */
/* -------------------------------------------------------------------------- */

/**
 * §4.2: "Overdue status should be derived automatically when the due date has
 * passed and the invoice remains unpaid."
 *
 * The column is stored (so list views filter on an index rather than on a
 * computed expression) and this is what keeps it true. One statement, no rows
 * read into the app, and idempotent — re-running it on an already-correct table
 * updates nothing. Called by the surfaces that display status rather than by a
 * cron job, so a self-hosted install with no scheduler still shows the truth.
 */
export async function syncOverdueStatuses(): Promise<number> {
  const businessId = await currentBusinessId();
  if (!businessId) return 0;

  const today = todayIso();

  const promoted = await db
    .update(documents)
    .set({ status: "overdue", updatedAt: new Date() })
    .where(
      and(
        eq(documents.businessId, businessId),
        inArray(documents.status, ["sent", "unpaid"]),
        isNotNull(documents.dueDate),
        sql`${documents.dueDate} < ${today}`,
        eq(documents.documentType, "invoice"),
      ),
    )
    .returning({ id: documents.id });

  // A document that was overdue and has since been given a later due date (or
  // had its due date cleared) must fall back, or the status lies in the other
  // direction.
  const demoted = await db
    .update(documents)
    .set({ status: "unpaid", updatedAt: new Date() })
    .where(
      and(
        eq(documents.businessId, businessId),
        eq(documents.status, "overdue"),
        or(sql`${documents.dueDate} >= ${today}`, sql`${documents.dueDate} is null`),
      ),
    )
    .returning({ id: documents.id });

  return promoted.length + demoted.length;
}

/* -------------------------------------------------------------------------- */
/* List view                                                                  */
/* -------------------------------------------------------------------------- */

export interface DocumentListQuery {
  /** Restrict to these types. Omit for every type (the /documents view). */
  types?: readonly DocumentType[];
  filter?: DocumentFilter;
  search?: string;
  clientId?: string;
  /** Inclusive issue-date bounds, "YYYY-MM-DD". */
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

export interface DocumentListRow {
  id: string;
  documentType: DocumentType;
  status: DocumentStatus;
  number: string | null;
  reference: string | null;
  issueDate: string;
  dueDate: string | null;
  currency: string;
  total: Money;
  paid: Money;
  balance: Money;
  clientId: string | null;
  clientName: string | null;
}

export interface CurrencyRollup {
  currency: string;
  /** Everything issued in the filtered set. */
  issued: Money;
  /** Issued and still owed. */
  outstanding: Money;
  /** Received against the filtered set. */
  paid: Money;
  count: number;
}

export interface DocumentListPage {
  rows: DocumentListRow[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
  /** Aggregates across every match, not just the page shown (§4.2). */
  rollups: CurrencyRollup[];
  /** How many documents exist at all, so "none yet" reads differently to "none match". */
  totalUnfiltered: number;
}

export const DOCUMENTS_PAGE_SIZE = 25;

/**
 * Sum of payments per document, as a correlated subquery. A join would multiply
 * the rows the pager is trying to count; `coalesce` keeps the column non-null so
 * the money engine never sees a null amount.
 *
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
const paidAmountSql = sql<number>`(
  select coalesce(sum(pay.amount), 0)::bigint
  from payments pay
  where pay.document_id = documents.id
)`;

function listConditions(query: DocumentListQuery, businessId: string): SQL[] {
  const conditions: SQL[] = [eq(documents.businessId, businessId)];

  if (query.types && query.types.length > 0) {
    conditions.push(inArray(documents.documentType, [...query.types]));
  }

  const filter = filterCondition(query.filter ?? "all");
  if (filter) conditions.push(filter);

  const search = searchCondition(query.search ?? "");
  if (search) conditions.push(search);

  if (query.clientId && isUuid(query.clientId)) {
    conditions.push(eq(documents.clientId, query.clientId));
  }
  if (query.from) conditions.push(gte(documents.issueDate, query.from));
  if (query.to) conditions.push(lte(documents.issueDate, query.to));

  return conditions;
}

/** One page of a document list, plus the aggregate totals §4.2 asks for. */
export async function listDocuments(
  query: DocumentListQuery = {},
): Promise<DocumentListPage> {
  const user = await requirePermission("view_document");

  const conditions = listConditions(query, user.businessId);
  const where = and(...conditions);
  const pageSize = Math.min(Math.max(query.pageSize ?? DOCUMENTS_PAGE_SIZE, 1), 200);

  const typeScope =
    query.types && query.types.length > 0
      ? and(eq(documents.businessId, user.businessId), inArray(documents.documentType, [...query.types]))
      : eq(documents.businessId, user.businessId);

  const [[totals], [scopeTotals]] = await Promise.all([
    db.select({ value: count() }).from(documents).leftJoin(clients, eq(clients.id, documents.clientId)).where(where),
    db.select({ value: count() }).from(documents).where(typeScope),
  ]);

  const total = totals?.value ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(query.page ?? 1, 1), pageCount);

  const [rows, aggregateRows] = await Promise.all([
    db
      .select({
        id: documents.id,
        documentType: documents.documentType,
        status: documents.status,
        number: documents.number,
        reference: documents.reference,
        issueDate: documents.issueDate,
        dueDate: documents.dueDate,
        currency: documents.currency,
        totalAmount: documents.totalAmount,
        paidAmount: paidAmountSql,
        clientId: documents.clientId,
        clientName: clients.companyName,
      })
      .from(documents)
      .leftJoin(clients, eq(clients.id, documents.clientId))
      .where(where)
      .orderBy(desc(documents.issueDate), desc(documents.createdAt), desc(documents.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db
      .select({
        status: documents.status,
        currency: documents.currency,
        totalAmount: documents.totalAmount,
        paidAmount: paidAmountSql,
      })
      .from(documents)
      .leftJoin(clients, eq(clients.id, documents.clientId))
      .where(where),
  ]);

  return {
    rows: rows.map(toListRow),
    total,
    page,
    pageSize,
    pageCount,
    rollups: rollUp(aggregateRows),
    totalUnfiltered: scopeTotals?.value ?? 0,
  };
}

function toListRow(row: {
  id: string;
  documentType: DocumentType;
  status: DocumentStatus;
  number: string | null;
  reference: string | null;
  issueDate: string;
  dueDate: string | null;
  currency: string;
  totalAmount: number;
  paidAmount: number | string;
  clientId: string | null;
  clientName: string | null;
}): DocumentListRow {
  const total = money(row.totalAmount, row.currency);
  const paid = money(Number(row.paidAmount), row.currency);

  return {
    id: row.id,
    documentType: row.documentType,
    status: row.status,
    number: row.number,
    reference: row.reference,
    issueDate: row.issueDate,
    dueDate: row.dueDate,
    currency: row.currency,
    total,
    paid,
    balance: subtract(total, paid),
    clientId: row.clientId,
    clientName: row.clientName,
  };
}

/** Per-currency issued / outstanding / received, added by the money engine. */
export function rollUp(
  rows: readonly {
    status: DocumentStatus;
    currency: string;
    totalAmount: number;
    paidAmount: number | string;
  }[],
): CurrencyRollup[] {
  const byCurrency = new Map<string, CurrencyRollup>();

  for (const row of rows) {
    const currency = row.currency;
    const entry =
      byCurrency.get(currency) ??
      {
        currency,
        issued: zero(currency),
        outstanding: zero(currency),
        paid: zero(currency),
        count: 0,
      };

    entry.count += 1;

    if (!UNISSUED_STATUSES.includes(row.status)) {
      const total = money(row.totalAmount, currency);
      const paid = money(Number(row.paidAmount), currency);
      entry.issued = add(entry.issued, total);
      entry.paid = add(entry.paid, paid);
      if (row.status !== "paid" && row.status !== "accepted") {
        entry.outstanding = add(entry.outstanding, subtract(total, paid));
      }
    }

    byCurrency.set(currency, entry);
  }

  return [...byCurrency.values()].sort((a, b) => a.currency.localeCompare(b.currency));
}

/* -------------------------------------------------------------------------- */
/* Detail view                                                                */
/* -------------------------------------------------------------------------- */

export interface DocumentLineView {
  id: string;
  description: string;
  quantity: string;
  unit: string | null;
  unitPrice: string;
  discountPercent: string;
  taxRatePercent: string;
  net: Money;
  tax: Money;
  total: Money;
}

export interface DocumentAttachmentView {
  id: string;
  originalFilename: string;
  mimeType: string;
  byteSize: number;
  createdAt: Date;
}

export interface DocumentPaymentView {
  id: string;
  amount: Money;
  paidAt: Date;
  method: PaymentMethod;
  reference: string | null;
  notes: string | null;
  recordedBy: string | null;
}

export interface DocumentDetail {
  id: string;
  documentType: DocumentType;
  status: DocumentStatus;
  number: string | null;
  reference: string | null;
  issueDate: string;
  deliveryDate: string | null;
  dueDate: string | null;
  currency: string;
  notes: string | null;
  footerText: string | null;
  paymentInstructions: string | null;
  taxBreakdown: StoredTaxBreakdownRow[];
  subtotal: Money;
  discountTotal: Money;
  netTotal: Money;
  taxTotal: Money;
  total: Money;
  deposit: Money;
  depositPercent: string | null;
  paid: Money;
  balance: Money;
  sentAt: Date | null;
  paidAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  createdBy: string | null;
  themeName: string | null;
  client: {
    id: string;
    companyName: string;
    contactPerson: string | null;
    email: string | null;
    phone: string | null;
    taxNumber: string | null;
  } | null;
  lines: DocumentLineView[];
  payments: DocumentPaymentView[];
  attachments: DocumentAttachmentView[];
}

/** One document with its lines, payments and client. `null` when unknown. */
export async function getDocumentDetail(id: string): Promise<DocumentDetail | null> {
  const user = await requirePermission("view_document");

  if (!isUuid(id)) return null;

  const [row] = await db
    .select({
      document: documents,
      clientId: clients.id,
      clientName: clients.companyName,
      clientContact: clients.contactPerson,
      clientEmail: clients.email,
      clientPhone: clients.phone,
      clientTaxNumber: clients.taxNumber,
      themeName: themes.name,
      createdBy: users.name,
    })
    .from(documents)
    .leftJoin(clients, eq(clients.id, documents.clientId))
    .leftJoin(themes, eq(themes.id, documents.themeId))
    .leftJoin(users, eq(users.id, documents.createdByUserId))
    .where(and(eq(documents.id, id), eq(documents.businessId, user.businessId)))
    .limit(1);

  if (!row) return null;

  const document = row.document;
  const currency = document.currency;

  const [lineRows, paymentRows, attachmentRows] = await Promise.all([
    db
      .select()
      .from(documentLineItems)
      .where(eq(documentLineItems.documentId, id))
      .orderBy(asc(documentLineItems.sortOrder), asc(documentLineItems.createdAt)),
    db
      .select({
        id: payments.id,
        amount: payments.amount,
        currency: payments.currency,
        paidAt: payments.paidAt,
        method: payments.method,
        reference: payments.reference,
        notes: payments.notes,
        recordedBy: users.name,
      })
      .from(payments)
      .leftJoin(users, eq(users.id, payments.recordedByUserId))
      .where(eq(payments.documentId, id))
      .orderBy(desc(payments.paidAt)),
    db
      .select({
        id: attachments.id,
        originalFilename: attachments.originalFilename,
        mimeType: attachments.mimeType,
        byteSize: attachments.byteSize,
        createdAt: attachments.createdAt,
      })
      .from(attachments)
      .where(eq(attachments.documentId, id))
      .orderBy(asc(attachments.sortOrder), asc(attachments.createdAt)),
  ]);

  const total = money(document.totalAmount, currency);
  const paid = paymentRows.reduce(
    (running, payment) => add(running, money(payment.amount, payment.currency)),
    zero(currency),
  );

  return {
    id: document.id,
    documentType: document.documentType,
    status: document.status,
    number: document.number,
    reference: document.reference,
    issueDate: document.issueDate,
    deliveryDate: document.deliveryDate,
    dueDate: document.dueDate,
    currency,
    notes: document.notes,
    footerText: document.footerText,
    paymentInstructions: document.paymentInstructions,
    taxBreakdown: document.taxBreakdown ?? [],
    subtotal: money(document.subtotalAmount, currency),
    discountTotal: money(document.discountTotalAmount, currency),
    netTotal: money(document.netTotalAmount, currency),
    taxTotal: money(document.taxTotalAmount, currency),
    total,
    deposit: money(document.depositAmount, currency),
    depositPercent: document.depositPercent,
    paid,
    balance: subtract(total, paid),
    sentAt: document.sentAt,
    paidAt: document.paidAt,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
    createdBy: row.createdBy,
    themeName: row.themeName,
    client: row.clientId
      ? {
          id: row.clientId,
          companyName: row.clientName ?? "",
          contactPerson: row.clientContact,
          email: row.clientEmail,
          phone: row.clientPhone,
          taxNumber: row.clientTaxNumber,
        }
      : null,
    lines: lineRows.map((line) => ({
      id: line.id,
      description: line.description,
      quantity: line.quantity,
      unit: line.unit,
      unitPrice: line.unitPrice,
      discountPercent: line.discountPercent,
      taxRatePercent: line.taxRatePercent,
      net: money(line.lineNetAmount, line.currency),
      tax: money(line.lineTaxAmount, line.currency),
      total: money(line.lineTotalAmount, line.currency),
    })),
    payments: paymentRows.map((payment) => ({
      id: payment.id,
      amount: money(payment.amount, payment.currency),
      paidAt: payment.paidAt,
      method: payment.method,
      reference: payment.reference,
      notes: payment.notes,
      recordedBy: payment.recordedBy,
    })),
    attachments: attachmentRows,
  };
}

/**
 * The stored file behind a document attachment, for the download route only.
 *
 * Deliberately **not** gated by `requirePermission` — a throw there would
 * surface as an unhandled error in the route handler rather than the 404 an
 * unauthorised request must get (see `@/lib/expenses/queries`'
 * `getExpenseReceiptForDownload`, which the route mirrors). The caller checks
 * `view_document` itself before this ever runs.
 *
 * Returns `storagePath` — the one projection in this module that does — and is
 * scoped to attachments that belong to a document, so an expense receipt can
 * never be fetched through this route.
 */
export async function getDocumentAttachmentForDownload(attachmentId: string): Promise<{
  id: string;
  documentId: string;
  storagePath: string;
  originalFilename: string;
  mimeType: string;
  byteSize: number;
} | null> {
  const businessId = await currentBusinessId();
  if (!businessId || !isUuid(attachmentId)) return null;

  const [row] = await db
    .select({
      id: attachments.id,
      documentId: attachments.documentId,
      storagePath: attachments.storagePath,
      originalFilename: attachments.originalFilename,
      mimeType: attachments.mimeType,
      byteSize: attachments.byteSize,
    })
    .from(attachments)
    .where(
      and(
        eq(attachments.id, attachmentId),
        isNotNull(attachments.documentId),
        eq(attachments.businessId, businessId),
      ),
    )
    .limit(1);

  if (!row || !row.documentId) return null;
  return { ...row, documentId: row.documentId };
}

/** The editor's starting point when a draft is reopened. */
export async function getDocumentForEditing(id: string) {
  const user = await requirePermission("edit_document");

  if (!isUuid(id)) return null;

  const [document] = await db
    .select()
    .from(documents)
    .where(and(eq(documents.id, id), eq(documents.businessId, user.businessId)))
    .limit(1);
  if (!document) return null;

  const lines = await db
    .select()
    .from(documentLineItems)
    .where(eq(documentLineItems.documentId, id))
    .orderBy(asc(documentLineItems.sortOrder), asc(documentLineItems.createdAt));

  return { document, lines };
}

/**
 * The number already allocated to one draft, if any — what the live preview
 * prints on the sheet instead of the *next* number in the series. Tenant-scoped
 * and uuid-guarded like every read here; an id from another business, or a
 * malformed one, answers `null` rather than leaking that it exists.
 */
export async function documentNumberForBusiness(
  id: string,
  businessId: string,
): Promise<string | null> {
  if (!isUuid(id)) return null;

  const [row] = await db
    .select({ number: documents.number })
    .from(documents)
    .where(and(eq(documents.id, id), eq(documents.businessId, businessId)))
    .limit(1);

  return row?.number ?? null;
}

/* -------------------------------------------------------------------------- */
/* Pickers                                                                    */
/* -------------------------------------------------------------------------- */

export interface ClientOption {
  id: string;
  companyName: string;
  currency: string;
  defaultPaymentTermsDays: number | null;
}

/** Active clients for the editor's client picker. */
export async function listClientOptions(): Promise<ClientOption[]> {
  const user = await requirePermission("view_document");

  return db
    .select({
      id: clients.id,
      companyName: clients.companyName,
      currency: clients.currency,
      defaultPaymentTermsDays: clients.defaultPaymentTermsDays,
    })
    .from(clients)
    .where(and(eq(clients.businessId, user.businessId), eq(clients.isArchived, false)))
    .orderBy(asc(sql`lower(${clients.companyName})`));
}

/** Counts behind the list-view filter chips, for one type scope. */
export async function countDocumentsByFilter(
  types?: readonly DocumentType[],
): Promise<Record<DocumentFilter, number>> {
  const user = await requirePermission("view_document");

  const scope =
    types && types.length > 0
      ? and(eq(documents.businessId, user.businessId), inArray(documents.documentType, [...types]))
      : eq(documents.businessId, user.businessId);

  const [row] = await db
    .select({
      all: count(),
      draft: sql<number>`count(*) filter (where ${documents.status} = 'draft')::int`.mapWith(Number),
      paid: sql<number>`count(*) filter (where ${documents.status} in ('paid','accepted'))::int`.mapWith(
        Number,
      ),
      unpaid:
        sql<number>`count(*) filter (where ${documents.status} in ('sent','unpaid','overdue'))::int`.mapWith(
          Number,
        ),
      overdue: sql<number>`count(*) filter (where ${documents.status} = 'overdue')::int`.mapWith(
        Number,
      ),
      // The estimate chips. Counted in the same pass rather than a second
      // query: these are filtered aggregates over rows already being scanned,
      // so three more costs nothing measurable and keeps one round trip.
      sent: sql<number>`count(*) filter (where ${documents.status} = 'sent')::int`.mapWith(Number),
      accepted: sql<number>`count(*) filter (where ${documents.status} = 'accepted')::int`.mapWith(
        Number,
      ),
      declined: sql<number>`count(*) filter (where ${documents.status} = 'declined')::int`.mapWith(
        Number,
      ),
    })
    .from(documents)
    .where(scope);

  return {
    all: row?.all ?? 0,
    draft: row?.draft ?? 0,
    paid: row?.paid ?? 0,
    unpaid: row?.unpaid ?? 0,
    overdue: row?.overdue ?? 0,
    sent: row?.sent ?? 0,
    accepted: row?.accepted ?? 0,
    declined: row?.declined ?? 0,
  };
}

/** Documents an estimate could be converted from / a credit note raised against. */
export async function listConvertibleDocuments(type: DocumentType) {
  const user = await requirePermission("create_document");

  return db
    .select({
      id: documents.id,
      number: documents.number,
      clientName: clients.companyName,
    })
    .from(documents)
    .leftJoin(clients, eq(clients.id, documents.clientId))
    .where(
      and(
        eq(documents.businessId, user.businessId),
        eq(documents.documentType, type),
        ne(documents.status, "draft"),
      ),
    )
    .orderBy(desc(documents.issueDate))
    .limit(100);
}
