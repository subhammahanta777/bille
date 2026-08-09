/**
 * Per-test isolation for the integration database.
 *
 * A disposable *schema* per test (or transactional rollback) was the two
 * options on the table; both add real machinery (a schema-per-worker naming
 * scheme, or threading a transaction handle through every module under test
 * in place of the shared `db` import). A single shared database, fully
 * truncated in `beforeEach`, needs neither: every spec starts from a genuinely
 * empty table set, `TRUNCATE … CASCADE` is one statement, and nothing under
 * test has to know it is being tested. The trade is that specs cannot run
 * concurrently against each other — `vitest.integration.config.mts` already
 * forces that with `fileParallelism: false` / `maxWorkers: 1`, so the trade
 * costs nothing here.
 *
 * All 16 tables from `src/db/schema.ts`, children before parents is not
 * required because `CASCADE` handles the foreign keys — order here is just
 * alphabetical for anyone diffing against a future migration.
 */

import { sql } from "drizzle-orm";

import { db } from "@/db/client";

const TABLES = [
  "attachments",
  "audit_log",
  "brand_assets",
  "businesses",
  "clients",
  "document_line_items",
  "documents",
  "expenses",
  "numbering_sequences",
  "payments",
  "products",
  "recurring_invoice_line_items",
  "recurring_invoices",
  "sessions",
  "settings",
  "themes",
  "users",
] as const;

/** Empties every table. Call in `beforeEach` — never in a spec's own logic. */
export async function resetDatabase(): Promise<void> {
  const identifiers = TABLES.map((table) => `"${table}"`).join(", ");
  await db.execute(sql.raw(`truncate table ${identifiers} restart identity cascade`));
}
