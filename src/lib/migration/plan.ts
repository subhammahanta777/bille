import "server-only";

/**
 * The dry run (§8 — "a column-mapping UI with a DRY-RUN preview showing
 * exactly what will be created, changed or skipped before anything is
 * written").
 *
 * `buildMigrationPlan` is the **only** place that decides what an import will
 * do. The preview calls it against `db` to show the operator a report; the
 * commit calls it again, inside the transaction, against `tx`, and then
 * applies exactly what it returned. There is no second code path that
 * recomputes matches or totals — a plan the operator reviewed and a plan that
 * gets written are always the same function evaluated on the same input.
 *
 * Matching is natural-key and read-only here: a client by email (preferred)
 * or company name, a document by document type + number. Nothing in this
 * module writes to the database.
 */

import { eq } from "drizzle-orm";

import type { Database, Transaction } from "@/db/client";
import { clients, documents, type Client, type DocumentType } from "@/db/schema";
import { documentTypeLabel } from "@/lib/documents/types";
import { toMajorString } from "@/lib/money/money";

import { readTable, type CsvTable } from "./csv";
import {
  deriveDocumentTotals,
  deriveStatusPlan,
  type DerivedDocumentTotals,
  type DerivedStatusPlan,
} from "./derive";
import { CLIENT_FIELDS, fieldLabel, selectFields, type ColumnMapping } from "./fields";
import {
  normaliseKey,
  normaliseNumberKey,
  parseClientRow,
  parseDocumentRow,
  type DateOrder,
  type ParsedClientRow,
  type ParsedDocumentRow,
} from "./parse";

type Db = Database | Transaction;

/* -------------------------------------------------------------------------- */
/* Input                                                                      */
/* -------------------------------------------------------------------------- */

export interface DatasetInput {
  csv: string;
  delimiter: string;
  mapping: ColumnMapping;
}

export interface MigrationOptions {
  dateOrder: DateOrder;
  defaultCurrency: string;
}

export interface MigrationInput {
  clients: DatasetInput | null;
  documents: DatasetInput | null;
  options: MigrationOptions;
}

/* -------------------------------------------------------------------------- */
/* Plan rows                                                                  */
/* -------------------------------------------------------------------------- */

export type ClientPlanAction = "create" | "update" | "unchanged" | "skip" | "error";
export type DocumentPlanAction = "create" | "skip" | "error";

export interface ClientPlanRow {
  index: number;
  lineNumber: number;
  action: ClientPlanAction;
  companyName: string;
  email: string | null;
  existingId: string | null;
  values: ParsedClientRow | null;
  /** Field labels that will actually change, e.g. "Phone", "City". */
  changes: string[];
  errors: string[];
  warnings: string[];
}

/** Where a document row's client comes from, once client rows are resolved. */
export type ClientRef =
  | { kind: "existing"; id: string }
  | { kind: "planned"; clientIndex: number }
  | { kind: "none" };

export interface DocumentPlanRow {
  index: number;
  lineNumber: number;
  action: DocumentPlanAction;
  number: string;
  documentType: DocumentType;
  clientDisplayName: string;
  clientRef: ClientRef;
  /** The engine-computed total, major-unit display string. */
  total: string;
  status: string;
  errors: string[];
  warnings: string[];
  parsed: ParsedDocumentRow | null;
  derivedTotals: DerivedDocumentTotals | null;
  statusPlan: DerivedStatusPlan | null;
}

export interface MigrationPlan {
  clients: ClientPlanRow[];
  documents: DocumentPlanRow[];
  clientsTable: CsvTable | null;
  documentsTable: CsvTable | null;
  totals: {
    clients: { create: number; update: number; unchanged: number; skip: number; error: number };
    documents: { create: number; skip: number; error: number };
  };
}

/* -------------------------------------------------------------------------- */
/* Client matching                                                           */
/* -------------------------------------------------------------------------- */

interface ClientMatch {
  /** Set once the client is (or will be) a real row: an existing id. */
  id: string | null;
  /** Set instead of `id` while the match is only a row in this same plan. */
  plannedIndex: number | null;
}

/** Mutable, in-memory index of "what will this client key resolve to". */
class ClientIndex {
  private byEmail = new Map<string, ClientMatch>();
  private byName = new Map<string, ClientMatch>();
  existingById = new Map<string, Client>();

  seed(rows: readonly Client[]): void {
    for (const row of rows) {
      this.existingById.set(row.id, row);
      const match: ClientMatch = { id: row.id, plannedIndex: null };
      if (row.email) this.byEmail.set(normaliseKey(row.email), match);
      this.byName.set(normaliseKey(row.companyName), match);
    }
  }

  find(email: string | null | undefined, companyName: string | null | undefined): ClientMatch | null {
    if (email) {
      const hit = this.byEmail.get(normaliseKey(email));
      if (hit) return hit;
    }
    if (companyName) {
      const hit = this.byName.get(normaliseKey(companyName));
      if (hit) return hit;
    }
    return null;
  }

  registerPlanned(email: string | null | undefined, companyName: string, clientIndex: number): void {
    const match: ClientMatch = { id: null, plannedIndex: clientIndex };
    if (email) this.byEmail.set(normaliseKey(email), match);
    this.byName.set(normaliseKey(companyName), match);
  }
}

/** Every field a client row may set, mapped onto the matching DB column. */
const CLIENT_DIFF_FIELDS = CLIENT_FIELDS;

function clientChanges(existing: Client, values: ParsedClientRow): string[] {
  const changes: string[] = [];
  for (const key of CLIENT_DIFF_FIELDS) {
    const incoming = values[key];
    if (incoming === undefined) continue;
    const current = existing[key as keyof Client];
    const same =
      typeof incoming === "number"
        ? current === incoming
        : String(current ?? "") === String(incoming);
    if (!same) changes.push(fieldLabel("clients", key));
  }
  return changes;
}

/** Only the fields the file actually supplied, ready for an `update().set()`. */
export function clientUpdateValues(values: ParsedClientRow): Partial<Client> {
  const update: Partial<Client> = {};
  for (const key of CLIENT_DIFF_FIELDS) {
    const incoming = values[key];
    if (incoming === undefined) continue;
    (update as Record<string, unknown>)[key] = incoming;
  }
  return update;
}

/** Every column a fresh client insert needs, from a fully-parsed row. */
export function clientInsertValues(values: ParsedClientRow, defaultCurrency: string, businessId: string) {
  return {
    businessId,
    companyName: values.companyName,
    contactPerson: values.contactPerson ?? null,
    email: values.email ?? null,
    phone: values.phone ?? null,
    website: values.website ?? null,
    billingAddressLine1: values.billingAddressLine1 ?? null,
    billingAddressLine2: values.billingAddressLine2 ?? null,
    billingCity: values.billingCity ?? null,
    billingRegion: values.billingRegion ?? null,
    billingPostalCode: values.billingPostalCode ?? null,
    billingCountry: values.billingCountry ?? null,
    taxNumber: values.taxNumber ?? null,
    registrationNumber: values.registrationNumber ?? null,
    currency: values.currency ?? defaultCurrency,
    defaultPaymentTermsDays: values.defaultPaymentTermsDays ?? null,
    notes: values.notes ?? null,
  };
}

/* -------------------------------------------------------------------------- */
/* Building the plan                                                         */
/* -------------------------------------------------------------------------- */

async function loadClientIndex(conn: Db, businessId: string): Promise<ClientIndex> {
  const index = new ClientIndex();
  index.seed(await conn.select().from(clients).where(eq(clients.businessId, businessId)));
  return index;
}

function planClientRows(
  table: CsvTable,
  mapping: ColumnMapping,
  index: ClientIndex,
  options: MigrationOptions,
): ClientPlanRow[] {
  const rows: ClientPlanRow[] = [];

  table.rows.forEach((row, position) => {
    const rowIndex = position + 1;
    const lineNumber = table.lineNumbers[position] ?? rowIndex + 1;
    const parsed = parseClientRow(mapping, row, options);

    if (!parsed.ok) {
      rows.push({
        index: rowIndex,
        lineNumber,
        action: "error",
        companyName: selectFields("clients", mapping, row).companyName ?? "",
        email: null,
        existingId: null,
        values: null,
        changes: [],
        errors: parsed.errors,
        warnings: parsed.warnings,
      });
      return;
    }

    const values = parsed.value;
    const match = index.find(values.email, values.companyName);

    if (match?.plannedIndex !== null && match?.plannedIndex !== undefined) {
      rows.push({
        index: rowIndex,
        lineNumber,
        action: "skip",
        companyName: values.companyName,
        email: values.email ?? null,
        existingId: null,
        values,
        changes: [],
        errors: [],
        warnings: [
          `Same client as row ${rows[match.plannedIndex]?.lineNumber ?? match.plannedIndex} in this file — not imported twice.`,
          ...parsed.warnings,
        ],
      });
      return;
    }

    if (match?.id) {
      const existing = index.existingById.get(match.id)!;
      const changes = clientChanges(existing, values);
      rows.push({
        index: rowIndex,
        lineNumber,
        action: changes.length > 0 ? "update" : "unchanged",
        companyName: values.companyName,
        email: values.email ?? null,
        existingId: match.id,
        values,
        changes,
        errors: [],
        warnings: parsed.warnings,
      });
      return;
    }

    index.registerPlanned(values.email, values.companyName, rowIndex - 1);
    rows.push({
      index: rowIndex,
      lineNumber,
      action: "create",
      companyName: values.companyName,
      email: values.email ?? null,
      existingId: null,
      values,
      changes: [],
      errors: [],
      warnings: parsed.warnings,
    });
  });

  return rows;
}

async function loadDocumentNumberIndex(conn: Db, businessId: string): Promise<Set<string>> {
  const rows = await conn
    .select({ documentType: documents.documentType, number: documents.number })
    .from(documents)
    .where(eq(documents.businessId, businessId));
  const set = new Set<string>();
  for (const row of rows) {
    if (row.number) set.add(`${row.documentType}:${normaliseNumberKey(row.number)}`);
  }
  return set;
}

function planDocumentRows(
  table: CsvTable,
  mapping: ColumnMapping,
  options: MigrationOptions,
  clientIndex: ClientIndex,
  existingNumbers: Set<string>,
): DocumentPlanRow[] {
  const rows: DocumentPlanRow[] = [];
  const seenInBatch = new Set<string>();

  table.rows.forEach((row, position) => {
    const rowIndex = position + 1;
    const lineNumber = table.lineNumbers[position] ?? rowIndex + 1;
    const parsed = parseDocumentRow(mapping, row, options);

    if (!parsed.ok) {
      const cells = selectFields("documents", mapping, row);
      rows.push({
        index: rowIndex,
        lineNumber,
        action: "error",
        number: cells.number ?? "",
        documentType: "invoice",
        clientDisplayName: cells.clientName ?? cells.clientEmail ?? "",
        clientRef: { kind: "none" },
        total: "",
        status: "",
        errors: parsed.errors,
        warnings: parsed.warnings,
        parsed: null,
        derivedTotals: null,
        statusPlan: null,
      });
      return;
    }

    const value = parsed.value;
    const naturalKey = `${value.documentType}:${normaliseNumberKey(value.number)}`;
    const clientDisplayName = value.clientName ?? value.clientEmail ?? "";

    if (existingNumbers.has(naturalKey) || seenInBatch.has(naturalKey)) {
      rows.push({
        index: rowIndex,
        lineNumber,
        action: "skip",
        number: value.number,
        documentType: value.documentType,
        clientDisplayName,
        clientRef: { kind: "none" },
        total: value.figures.total,
        status: value.status,
        errors: [],
        warnings: [
          existingNumbers.has(naturalKey)
            ? `A ${documentTypeLabel(value.documentType).toLowerCase()} numbered ${value.number} is already on file — not imported twice.`
            : `Duplicate of another row in this file numbered ${value.number} — only the first was imported.`,
          ...parsed.warnings,
        ],
        parsed: value,
        derivedTotals: null,
        statusPlan: null,
      });
      return;
    }

    const match = clientIndex.find(value.clientEmail, value.clientName);
    const clientRef: ClientRef = match?.id
      ? { kind: "existing", id: match.id }
      : match?.plannedIndex !== null && match?.plannedIndex !== undefined
        ? { kind: "planned", clientIndex: match.plannedIndex }
        : { kind: "none" };

    const errors: string[] = [];
    if (clientRef.kind === "none") {
      errors.push(
        clientDisplayName
          ? `No client matched "${clientDisplayName}" — add it to the client file or the account first.`
          : "This row has no client name or email to match against the directory.",
      );
    }

    const derivedTotals = deriveDocumentTotals(value);
    const statusPlan = deriveStatusPlan(value, derivedTotals.totals);

    const warnings = [...parsed.warnings];
    if (derivedTotals.simplified) {
      warnings.push(
        "The discount, tax and net figures did not total cleanly together; imported using the stated gross total only, with no tax or discount breakdown.",
      );
    }
    if (derivedTotals.totalMismatch) {
      warnings.push(
        `Recomputed total ${derivedTotals.totalMismatch.computedTotal} does not exactly match the file's ${derivedTotals.totalMismatch.fileTotal}.`,
      );
    }

    seenInBatch.add(naturalKey);

    rows.push({
      index: rowIndex,
      lineNumber,
      action: errors.length > 0 ? "error" : "create",
      number: value.number,
      documentType: value.documentType,
      clientDisplayName,
      clientRef,
      total: toMajorString(derivedTotals.totals.total),
      status: statusPlan.status,
      errors,
      warnings,
      parsed: value,
      derivedTotals,
      statusPlan,
    });
  });

  return rows;
}

function summarise(plan: Omit<MigrationPlan, "totals">): MigrationPlan["totals"] {
  const clientTotals = { create: 0, update: 0, unchanged: 0, skip: 0, error: 0 };
  for (const row of plan.clients) clientTotals[row.action] += 1;

  const documentTotals = { create: 0, skip: 0, error: 0 };
  for (const row of plan.documents) documentTotals[row.action] += 1;

  return { clients: clientTotals, documents: documentTotals };
}

/**
 * Parse, match and derive everything an import will do, without writing
 * anything. Call with `db` for the preview and with the open transaction for
 * the commit — same function, same result, so what the operator approved is
 * what gets written.
 *
 * `businessId` scopes every read (existing clients, existing document
 * numbers) to the importing business — an owner previewing or committing an
 * import must only ever match against, or collide with, their own tenant's
 * data.
 */
export async function buildMigrationPlan(
  input: MigrationInput,
  conn: Db,
  businessId: string,
): Promise<MigrationPlan> {
  const clientIndex = await loadClientIndex(conn, businessId);

  const clientsTable = input.clients ? readTable(input.clients.csv, input.clients.delimiter) : null;
  const clientRows =
    clientsTable && input.clients
      ? planClientRows(clientsTable, input.clients.mapping, clientIndex, input.options)
      : [];

  const existingNumbers = await loadDocumentNumberIndex(conn, businessId);
  const documentsTable = input.documents
    ? readTable(input.documents.csv, input.documents.delimiter)
    : null;
  const documentRows =
    documentsTable && input.documents
      ? planDocumentRows(documentsTable, input.documents.mapping, input.options, clientIndex, existingNumbers)
      : [];

  const plan: Omit<MigrationPlan, "totals"> = {
    clients: clientRows,
    documents: documentRows,
    clientsTable,
    documentsTable,
  };

  return { ...plan, totals: summarise(plan) };
}
