"use server";

/**
 * Client directory mutations.
 *
 * Every export is a Server Action, and every one of them opens with
 * `requirePermission("manage_clients")` before it touches data — per the
 * contract in `src/lib/auth/rbac.ts`, hiding a button is a courtesy and the
 * guard is the control. An accountant POSTing this by hand gets the same 403
 * the missing button implies.
 *
 * Actions that navigate afterwards `redirect()`; actions that leave the user
 * where they are call `refresh()` so the server-rendered list re-reads.
 */

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { db } from "@/db/client";
import { clients } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { isAuthorizationError, requirePermission } from "@/lib/auth";

import {
  MAX_IMPORT_ROWS,
  buildImportRows,
  isWithinImportByteLimit,
  missingRequiredFields,
  parseCsvTable,
  type ColumnMapping,
} from "./csv";
import { getClientById, getClientReferences, loadExistingClientIndex } from "./queries";
import {
  CLIENT_FIELD_KEYS,
  clientColumnValues,
  clientFieldErrors,
  clientFormValuesFromFormData,
  clientIdSchema,
  clientInputSchema,
  type ClientFormState,
} from "./schema";

/* -------------------------------------------------------------------------- */
/* Shared result shapes                                                       */
/* -------------------------------------------------------------------------- */

/** What a non-form action hands back to the button that called it. */
export type ActionResult = { ok: true; message?: string } | { ok: false; message: string };

/**
 * `AuthorizationError` carries a message written for a human, so a denied
 * action becomes an inline message rather than an error boundary. Anything else
 * — including Next's redirect signal, which is how "not signed in" is expressed
 * — is re-thrown untouched.
 */
function authorizationMessage(error: unknown): string {
  if (isAuthorizationError(error)) return error.message;
  throw error;
}

/* -------------------------------------------------------------------------- */
/* Create and edit                                                            */
/* -------------------------------------------------------------------------- */

/**
 * Create a client, then go to its detail page.
 *
 * Shaped for `useActionState`: returns state on failure, never returns on
 * success (the redirect throws).
 */
export async function createClientAction(
  _prevState: ClientFormState,
  formData: FormData,
): Promise<ClientFormState> {
  const values = clientFormValuesFromFormData(formData);

  let user;
  try {
    user = await requirePermission("manage_clients");
  } catch (error) {
    return { status: "error", message: authorizationMessage(error), values };
  }

  const parsed = clientInputSchema.safeParse(values);
  if (!parsed.success) {
    return {
      status: "error",
      message: "Check the highlighted fields and try again.",
      fieldErrors: clientFieldErrors(parsed.error),
      values,
    };
  }

  const [created] = await db
    .insert(clients)
    .values({ ...clientColumnValues(parsed.data), businessId: user.businessId })
    .returning({ id: clients.id });

  if (!created) {
    return { status: "error", message: "The client could not be saved. Try again.", values };
  }

  redirect(`/clients/${created.id}`);
}

/** Update an existing client. Bind the id at the call site: `.bind(null, id)`. */
export async function updateClientAction(
  clientId: string,
  _prevState: ClientFormState,
  formData: FormData,
): Promise<ClientFormState> {
  const values = clientFormValuesFromFormData(formData);

  let user;
  try {
    user = await requirePermission("manage_clients");
  } catch (error) {
    return { status: "error", message: authorizationMessage(error), values };
  }

  const id = clientIdSchema.safeParse(clientId);
  if (!id.success) {
    return { status: "error", message: "That client could not be found.", values };
  }

  const parsed = clientInputSchema.safeParse(values);
  if (!parsed.success) {
    return {
      status: "error",
      message: "Check the highlighted fields and try again.",
      fieldErrors: clientFieldErrors(parsed.error),
      values,
    };
  }

  const [updated] = await db
    .update(clients)
    .set({ ...clientColumnValues(parsed.data), updatedAt: new Date() })
    .where(and(eq(clients.id, id.data), eq(clients.businessId, user.businessId)))
    .returning({ id: clients.id });

  if (!updated) {
    return { status: "error", message: "That client could not be found.", values };
  }

  redirect(`/clients/${updated.id}`);
}

/* -------------------------------------------------------------------------- */
/* Archive, restore, delete                                                   */
/* -------------------------------------------------------------------------- */

async function setArchived(clientId: string, isArchived: boolean): Promise<ActionResult> {
  let user;
  try {
    user = await requirePermission("manage_clients");
  } catch (error) {
    return { ok: false, message: authorizationMessage(error) };
  }

  const id = clientIdSchema.safeParse(clientId);
  if (!id.success) return { ok: false, message: "That client could not be found." };

  const [updated] = await db
    .update(clients)
    .set({ isArchived, updatedAt: new Date() })
    .where(and(eq(clients.id, id.data), eq(clients.businessId, user.businessId)))
    .returning({ id: clients.id });

  if (!updated) return { ok: false, message: "That client could not be found." };

  refresh();
  return { ok: true };
}

/**
 * Archive: the safe retirement. The record stays, its documents keep resolving,
 * and it drops out of the pickers — which is what "removing a client" almost
 * always means once anything has been billed.
 */
export async function archiveClientAction(clientId: string): Promise<ActionResult> {
  return setArchived(clientId, true);
}

export async function restoreClientAction(clientId: string): Promise<ActionResult> {
  return setArchived(clientId, false);
}

/**
 * Hard delete, permitted only while the client has no history.
 *
 * The foreign keys are `on delete restrict`, so the database would refuse this
 * regardless; checking first is what turns a constraint violation into an
 * explanation and a suggestion to archive instead.
 */
export async function deleteClientAction(clientId: string): Promise<ActionResult> {
  let user;
  try {
    user = await requirePermission("manage_clients");
  } catch (error) {
    return { ok: false, message: authorizationMessage(error) };
  }

  const id = clientIdSchema.safeParse(clientId);
  if (!id.success) return { ok: false, message: "That client could not be found." };

  // `getClientById` / `getClientReferences` already scope by the caller's
  // business, so a cross-tenant id reads as "not found" here too.
  const client = await getClientById(id.data);
  if (!client) return { ok: false, message: "That client could not be found." };

  const references = await getClientReferences(id.data);
  if (references.any) {
    return { ok: false, message: describeReferences(references) };
  }

  await db
    .delete(clients)
    .where(and(eq(clients.id, id.data), eq(clients.businessId, user.businessId)));
  refresh();
  return { ok: true, message: `${client.companyName} was deleted.` };
}

function describeReferences(references: {
  documents: number;
  recurringInvoices: number;
  expenses: number;
}): string {
  const parts: string[] = [];
  if (references.documents > 0) {
    parts.push(plural(references.documents, "document", "documents"));
  }
  if (references.recurringInvoices > 0) {
    parts.push(plural(references.recurringInvoices, "recurring invoice", "recurring invoices"));
  }
  if (references.expenses > 0) {
    parts.push(plural(references.expenses, "expense", "expenses"));
  }

  return `This client cannot be deleted — it still has ${joinList(parts)}. Archive it instead to keep the history intact.`;
}

function plural(value: number, one: string, many: string): string {
  return `${value} ${value === 1 ? one : many}`;
}

function joinList(parts: string[]): string {
  if (parts.length <= 1) return parts[0] ?? "";
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/* -------------------------------------------------------------------------- */
/* Bulk CSV import                                                            */
/* -------------------------------------------------------------------------- */

/**
 * The mapping arrives as `{ field: columnIndex }` from the browser. It is
 * validated as a loose string record and then narrowed to the known field keys,
 * so an unknown key is dropped rather than failing the whole import.
 */
const columnMappingSchema = z
  .record(z.string(), z.number().int().min(0).max(512))
  .transform((raw): ColumnMapping => {
    const mapping: ColumnMapping = {};
    for (const key of CLIENT_FIELD_KEYS) {
      const index = raw[key];
      if (typeof index === "number") mapping[key] = index;
    }
    return mapping;
  });

const importInputSchema = z.object({
  /*
   * Refined on UTF-8 *bytes*, not on `.max()`, which counts UTF-16 code units:
   * a directory of accented or CJK names would otherwise slip roughly three
   * times the documented ceiling past a limit whose name says "bytes".
   */
  csv: z
    .string()
    .refine(isWithinImportByteLimit, "That file is too large to import in one go."),
  delimiter: z.string().min(1).max(1),
  mapping: columnMappingSchema,
  /** Leave rows alone when the company name or email is already on file. */
  skipExisting: z.boolean(),
});

/**
 * What the browser sends. This is the schema's *input* type — the mapping is
 * narrowed by a transform during parsing, and callers hand over the raw record.
 */
export type ImportInput = z.input<typeof importInputSchema>;

export type ImportOutcome = "imported" | "skipped" | "failed";

export interface ImportResultRow {
  /** Position among the data rows, matching the preview. */
  index: number;
  /** Line in the uploaded file. */
  lineNumber: number;
  companyName: string;
  outcome: ImportOutcome;
  /** Why it was skipped or how it failed. Empty for an import. */
  reasons: string[];
}

export interface ImportReport {
  imported: number;
  skipped: number;
  failed: number;
  rows: ImportResultRow[];
}

export type ImportActionResult =
  | { ok: true; report: ImportReport }
  | { ok: false; message: string };

/**
 * Run a mapped CSV import.
 *
 * The file is **re-parsed and re-validated here**. The browser already did both
 * to draw the preview, but that result arrives over the wire and is worth
 * exactly nothing as an authorisation or correctness statement.
 *
 * Rows are inserted one at a time rather than in a single statement, on purpose:
 * the requirement is a report of which rows imported and which failed, and one
 * `insert ... values (...), (...)` inside a transaction can only ever report
 * "all" or "none".
 */
export async function importClientsAction(input: ImportInput): Promise<ImportActionResult> {
  let user;
  try {
    user = await requirePermission("manage_clients");
  } catch (error) {
    return { ok: false, message: authorizationMessage(error) };
  }

  const parsed = importInputSchema.safeParse(input);
  if (!parsed.success) {
    const [issue] = parsed.error.issues;
    return { ok: false, message: issue?.message ?? "That import could not be read." };
  }

  const { csv, delimiter, mapping, skipExisting } = parsed.data;

  const table = parseCsvTable(csv, delimiter);
  if (table.headers.length === 0) {
    return { ok: false, message: "That file has no header row." };
  }
  if (table.rows.length === 0) {
    return { ok: false, message: "That file has a header row but no data rows." };
  }
  if (table.rows.length > MAX_IMPORT_ROWS) {
    return {
      ok: false,
      message: `That file has ${table.rows.length} rows. Import at most ${MAX_IMPORT_ROWS} at a time.`,
    };
  }

  const missing = missingRequiredFields(mapping);
  if (missing.length > 0) {
    return { ok: false, message: "Map a column to the company name before importing." };
  }

  const rows = buildImportRows(table, mapping);
  const existing = skipExisting ? await loadExistingClientIndex() : null;

  const results: ImportResultRow[] = [];
  let imported = 0;
  let skipped = 0;
  let failed = 0;

  for (const row of rows) {
    const companyName = row.data?.companyName ?? row.values.companyName ?? "(no company name)";

    if (row.status === "invalid" || !row.data) {
      failed += 1;
      results.push({
        index: row.index,
        lineNumber: row.lineNumber,
        companyName,
        outcome: "failed",
        reasons: row.errors,
      });
      continue;
    }

    if (existing) {
      const email = row.data.email?.trim().toLowerCase();
      const name = row.data.companyName.trim().toLowerCase();
      const duplicateEmail = email !== undefined && existing.emails.has(email);
      const duplicateName = existing.companyNames.has(name);

      if (duplicateEmail || duplicateName) {
        skipped += 1;
        results.push({
          index: row.index,
          lineNumber: row.lineNumber,
          companyName,
          outcome: "skipped",
          reasons: [
            duplicateEmail
              ? "A client with this email is already in the directory."
              : "A client with this company name is already in the directory.",
          ],
        });
        continue;
      }
    }

    try {
      await db.insert(clients).values({ ...clientColumnValues(row.data), businessId: user.businessId });
      imported += 1;
      results.push({
        index: row.index,
        lineNumber: row.lineNumber,
        companyName,
        outcome: "imported",
        reasons: [],
      });

      // Keep the index current so two identical rows in the same file do not
      // both slip through when only one of them existed beforehand.
      if (existing) {
        const email = row.data.email?.trim().toLowerCase();
        if (email) existing.emails.add(email);
        existing.companyNames.add(row.data.companyName.trim().toLowerCase());
      }
    } catch (error) {
      failed += 1;
      results.push({
        index: row.index,
        lineNumber: row.lineNumber,
        companyName,
        outcome: "failed",
        reasons: [databaseMessage(error)],
      });
    }
  }

  refresh();
  return { ok: true, report: { imported, skipped, failed, rows: results } };
}

/**
 * A database failure, phrased for the operator reading the report. The driver's
 * own text mentions constraint names and column types, which is noise here.
 */
function databaseMessage(error: unknown): string {
  if (error instanceof Error && "code" in error && typeof error.code === "string") {
    if (error.code === "23505") return "A client with these details already exists.";
    if (error.code === "22001") return "One of the values is too long for its column.";
  }
  return "This row could not be saved.";
}
