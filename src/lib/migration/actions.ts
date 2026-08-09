"use server";

/**
 * Server Actions for the migration importer (§8).
 *
 * Two round trips, both re-validating and re-matching from the raw CSV text —
 * never from a plan the browser hands back:
 *
 *  - `previewMigrationAction` runs the dry run against `db` and writes
 *    nothing. This is the "showing exactly what will be created, changed or
 *    skipped before anything is written" step.
 *  - `commitMigrationAction` opens one transaction and hands it to
 *    `commitMigrationPlan`, which rebuilds the identical plan against that
 *    transaction and applies it.
 *
 * Gated on the owner role rather than a `PermissionAction`: this writes
 * clients, issued documents *and* the account-wide numbering sequence in one
 * pass, which is closer to the team/device-management surfaces than to
 * everyday document entry — see `requireRole`'s doc comment in
 * `@/lib/auth/rbac`.
 */

import { db } from "@/db/client";
import { isAuthorizationError, requireOwner } from "@/lib/auth";

import { MAX_MIGRATION_ROWS, readTable } from "./csv";
import { commitMigrationPlan, type MigrationReport } from "./commit";
import { buildMigrationPlan, type MigrationInput, type MigrationPlan } from "./plan";
import { migrationInputSchema, type MigrationInputPayload } from "./schema";

export type MigrationActionResult<T> = { ok: true; data: T } | { ok: false; message: string };

function authMessage(error: unknown): string {
  return isAuthorizationError(error) ? error.message : "You do not have permission to do this.";
}

/** Row-count and header checks that need the file actually parsed. */
function validateRowCounts(input: MigrationInput): string | null {
  const datasets: readonly [string, MigrationInput["clients"]][] = [
    ["clients", input.clients],
    ["documents", input.documents],
  ];

  for (const [label, dataset] of datasets) {
    if (!dataset) continue;
    const table = readTable(dataset.csv, dataset.delimiter);
    if (table.headers.length === 0) return `The ${label} file has no header row.`;
    if (table.rows.length === 0) return `The ${label} file has a header row but no data rows.`;
    if (table.rows.length > MAX_MIGRATION_ROWS) {
      return `The ${label} file has ${table.rows.length} rows. Import at most ${MAX_MIGRATION_ROWS} at a time.`;
    }
  }

  return null;
}

export async function previewMigrationAction(
  payload: MigrationInputPayload,
): Promise<MigrationActionResult<MigrationPlan>> {
  let businessId: string;
  try {
    businessId = (await requireOwner()).businessId;
  } catch (error) {
    if (isAuthorizationError(error)) return { ok: false, message: authMessage(error) };
    throw error;
  }

  const parsed = migrationInputSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "That could not be read." };
  }

  const input: MigrationInput = parsed.data;
  const rowCountError = validateRowCounts(input);
  if (rowCountError) return { ok: false, message: rowCountError };

  const plan = await buildMigrationPlan(input, db, businessId);
  return { ok: true, data: plan };
}

export async function commitMigrationAction(
  payload: MigrationInputPayload,
): Promise<MigrationActionResult<MigrationReport>> {
  let userId: string;
  let businessId: string;
  try {
    const user = await requireOwner();
    userId = user.id;
    businessId = user.businessId;
  } catch (error) {
    if (isAuthorizationError(error)) return { ok: false, message: authMessage(error) };
    throw error;
  }

  const parsed = migrationInputSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "That could not be read." };
  }

  const input: MigrationInput = parsed.data;
  const rowCountError = validateRowCounts(input);
  if (rowCountError) return { ok: false, message: rowCountError };

  try {
    const report = await db.transaction((tx) => commitMigrationPlan(input, tx, userId, businessId));
    return { ok: true, data: report };
  } catch (error) {
    console.error("Migration import failed", error);
    return { ok: false, message: "The import could not be completed. Nothing was written." };
  }
}
