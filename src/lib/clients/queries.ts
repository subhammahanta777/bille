import "server-only";

/**
 * Every read the client directory performs, in one place.
 *
 * `server-only` is not decoration: these functions embed the connection pool,
 * and a stray import from a client component would either fail the build or
 * ship the schema to the browser. The Server Actions in `./actions.ts` call
 * these; nothing else touches `db` for clients.
 *
 * **Every export opens with `requireUser()`**, per the rule in
 * `src/lib/auth/rbac.ts`: authorisation belongs at the data-access layer, not at
 * the call site. Reading the directory is open to every signed-in, active role —
 * an accountant reconciling documents has to be able to see who a document
 * belongs to — while `manage_clients` gates every *write* in `./actions.ts`. The
 * guard here is what stops the directory becoming readable the moment a
 * component that calls one of these is rendered from an unguarded parent.
 */

import { and, asc, count, desc, eq, ilike, or, sql, type SQL } from "drizzle-orm";

import { db } from "@/db/client";
import {
  clients,
  documents,
  expenses,
  recurringInvoices,
  type Client,
  type DocumentStatus,
  type DocumentType,
} from "@/db/schema";
import { requireUser } from "@/lib/auth/rbac";

import { summariseClientDocuments, type ClientDocumentSummary } from "./format";

/* -------------------------------------------------------------------------- */
/* Search helpers                                                             */
/* -------------------------------------------------------------------------- */

/**
 * Escape the LIKE wildcards in a user's search term.
 *
 * The term is parameterised by drizzle so this is not an injection defence — it
 * is a correctness one. Without it, searching for "50%" quietly matches every
 * client whose name starts "50".
 */
export function likePattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}

export type ClientFilter = "active" | "archived" | "all";

export const CLIENT_FILTERS: readonly ClientFilter[] = ["active", "archived", "all"];

export function parseClientFilter(value: string | undefined | null): ClientFilter {
  return CLIENT_FILTERS.includes(value as ClientFilter) ? (value as ClientFilter) : "active";
}

function filterCondition(filter: ClientFilter): SQL | undefined {
  if (filter === "active") return eq(clients.isArchived, false);
  if (filter === "archived") return eq(clients.isArchived, true);
  return undefined;
}

function searchCondition(search: string): SQL | undefined {
  const term = search.trim();
  if (term === "") return undefined;
  const pattern = likePattern(term);

  return or(
    ilike(clients.companyName, pattern),
    ilike(clients.contactPerson, pattern),
    ilike(clients.email, pattern),
    ilike(clients.phone, pattern),
    ilike(clients.taxNumber, pattern),
    ilike(clients.billingCity, pattern),
  );
}

/* -------------------------------------------------------------------------- */
/* List                                                                       */
/* -------------------------------------------------------------------------- */

export interface ListClientsOptions {
  search?: string;
  filter?: ClientFilter;
  limit?: number;
  offset?: number;
}

export interface ClientListRow {
  id: string;
  companyName: string;
  contactPerson: string | null;
  email: string | null;
  phone: string | null;
  currency: string;
  isArchived: boolean;
  /** How many documents reference this client — drives the delete guard. */
  documentCount: number;
}

export interface ClientListPage {
  rows: ClientListRow[];
  /** Matches for the current filter and search, ignoring pagination. */
  total: number;
  limit: number;
  offset: number;
}

export const CLIENTS_PAGE_SIZE = 50;

/**
 * The list view's query: name, contact, and how many documents exist, filtered
 * and searched. §4.6 — "A client list view should display client name and
 * contact person with per-client actions."
 */
export async function listClients(options: ListClientsOptions = {}): Promise<ClientListPage> {
  const user = await requireUser();

  const filter = options.filter ?? "active";
  const limit = Math.min(Math.max(options.limit ?? CLIENTS_PAGE_SIZE, 1), 200);
  const offset = Math.max(options.offset ?? 0, 0);

  const conditions = [
    eq(clients.businessId, user.businessId),
    filterCondition(filter),
    searchCondition(options.search ?? ""),
  ].filter((condition): condition is SQL => condition !== undefined);
  const where = and(...conditions);

  const [rows, totals] = await Promise.all([
    db
      .select({
        id: clients.id,
        companyName: clients.companyName,
        contactPerson: clients.contactPerson,
        email: clients.email,
        phone: clients.phone,
        currency: clients.currency,
        isArchived: clients.isArchived,
        // A left join + count rather than a correlated subquery: drizzle renders
        // columns *unqualified* inside a `sql` template, so `where client_id =
        // id` inside a subquery would silently resolve both names against the
        // inner table and count zero every time.
        documentCount: count(documents.id),
      })
      .from(clients)
      .leftJoin(
        documents,
        and(eq(documents.clientId, clients.id), eq(documents.businessId, user.businessId)),
      )
      .where(where)
      // Grouping by the primary key is enough for Postgres to allow the other
      // client columns in the select list.
      .groupBy(clients.id)
      // Sorted on the folded name so "acme" and "Acme" do not straddle the page
      // boundary depending on the database's collation.
      .orderBy(asc(sql`lower(${clients.companyName})`), asc(clients.id))
      .limit(limit)
      .offset(offset),
    db.select({ value: count() }).from(clients).where(where),
  ]);

  return { rows, total: totals[0]?.value ?? 0, limit, offset };
}

/** Counts for the filter chips, so the numbers do not depend on the page shown. */
export async function countClientsByState(): Promise<{
  active: number;
  archived: number;
  all: number;
}> {
  const user = await requireUser();

  const [row] = await db
    .select({
      all: count(),
      archived: sql<number>`count(*) filter (where ${clients.isArchived})::int`.mapWith(Number),
    })
    .from(clients)
    .where(eq(clients.businessId, user.businessId));

  const all = row?.all ?? 0;
  const archived = row?.archived ?? 0;
  return { all, archived, active: all - archived };
}

/* -------------------------------------------------------------------------- */
/* Single client                                                              */
/* -------------------------------------------------------------------------- */

export async function getClientById(id: string): Promise<Client | null> {
  const user = await requireUser();

  const [row] = await db
    .select()
    .from(clients)
    .where(and(eq(clients.id, id), eq(clients.businessId, user.businessId)))
    .limit(1);
  return row ?? null;
}

export interface ClientDocumentRow {
  id: string;
  documentType: DocumentType;
  status: DocumentStatus;
  number: string | null;
  issueDate: string;
  dueDate: string | null;
  currency: string;
  totalAmount: number;
}

/**
 * The client's document history (§4.6 — "a client detail view should show the
 * history of documents associated with that client").
 *
 * Real data from the `documents` table; an empty array until invoices exist is
 * the correct answer, not a placeholder.
 */
export async function listClientDocuments(
  clientId: string,
  limit = 100,
): Promise<ClientDocumentRow[]> {
  const user = await requireUser();

  return db
    .select({
      id: documents.id,
      documentType: documents.documentType,
      status: documents.status,
      number: documents.number,
      issueDate: documents.issueDate,
      dueDate: documents.dueDate,
      currency: documents.currency,
      totalAmount: documents.totalAmount,
    })
    .from(documents)
    .where(and(eq(documents.clientId, clientId), eq(documents.businessId, user.businessId)))
    .orderBy(desc(documents.issueDate), desc(documents.createdAt))
    .limit(limit);
}

/**
 * Totals across the client's *entire* history, not just the page shown.
 *
 * Summing in SQL would mean either one query per currency or a `group by` whose
 * results still need assembling, and the money engine is the only thing allowed
 * to add amounts — so the rows come back and `summariseClientDocuments` does the
 * arithmetic.
 */
export async function summariseClientHistory(clientId: string): Promise<ClientDocumentSummary> {
  const user = await requireUser();

  const rows = await db
    .select({
      status: documents.status,
      currency: documents.currency,
      totalAmount: documents.totalAmount,
    })
    .from(documents)
    .where(and(eq(documents.clientId, clientId), eq(documents.businessId, user.businessId)));

  return summariseClientDocuments(rows);
}

/* -------------------------------------------------------------------------- */
/* Reference counts (the delete guard)                                        */
/* -------------------------------------------------------------------------- */

export interface ClientReferences {
  documents: number;
  recurringInvoices: number;
  expenses: number;
  /** True when anything at all points at this client. */
  any: boolean;
}

/**
 * Everything that would be orphaned by a hard delete.
 *
 * `documents.client_id` and `recurring_invoices.client_id` are both `on delete
 * restrict`, so Postgres would refuse anyway — but a foreign-key violation is
 * not a sentence anyone should have to read. This turns it into a decision the
 * action can explain.
 */
export async function getClientReferences(clientId: string): Promise<ClientReferences> {
  const user = await requireUser();

  const [documentRows, recurringRows, expenseRows] = await Promise.all([
    db
      .select({ value: count() })
      .from(documents)
      .where(and(eq(documents.clientId, clientId), eq(documents.businessId, user.businessId))),
    db
      .select({ value: count() })
      .from(recurringInvoices)
      .where(
        and(
          eq(recurringInvoices.clientId, clientId),
          eq(recurringInvoices.businessId, user.businessId),
        ),
      ),
    db
      .select({ value: count() })
      .from(expenses)
      .where(and(eq(expenses.clientId, clientId), eq(expenses.businessId, user.businessId))),
  ]);

  const documentCount = documentRows[0]?.value ?? 0;
  const recurringCount = recurringRows[0]?.value ?? 0;
  const expenseCount = expenseRows[0]?.value ?? 0;

  return {
    documents: documentCount,
    recurringInvoices: recurringCount,
    expenses: expenseCount,
    any: documentCount + recurringCount + expenseCount > 0,
  };
}

/* -------------------------------------------------------------------------- */
/* Import support                                                             */
/* -------------------------------------------------------------------------- */

export interface ExistingClientIndex {
  emails: Set<string>;
  companyNames: Set<string>;
}

/**
 * A lowercase index of what is already in the directory, so a bulk import can
 * report "skipped — already in the directory" instead of creating a second
 * Acme Ltd. One scan beats one query per row; a self-hosted client list is
 * thousands of rows at the outside.
 */
export async function loadExistingClientIndex(): Promise<ExistingClientIndex> {
  const user = await requireUser();

  const rows = await db
    .select({ email: clients.email, companyName: clients.companyName })
    .from(clients)
    .where(eq(clients.businessId, user.businessId));

  const emails = new Set<string>();
  const companyNames = new Set<string>();

  for (const row of rows) {
    if (row.email) emails.add(row.email.trim().toLowerCase());
    companyNames.add(row.companyName.trim().toLowerCase());
  }

  return { emails, companyNames };
}
