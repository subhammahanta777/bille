/**
 * `SCHEMA.md` — the documented schema §6 asks for ("data export in open
 * formats... so the business is never locked in").
 *
 * A CSV nobody can interpret is not really open. This turns the same
 * `EXPORT_DATASETS` structure `datasets.ts` uses to build every row into a
 * markdown reference, so the column list a developer reads and the column
 * list a CSV actually has can never drift apart — there is one source, not a
 * hand-maintained doc that some other change forgets to update. Shipped inside
 * every backup archive.
 *
 * Pure: no database, no `server-only`.
 */

import { EXPORT_DATASETS, type ExportDataset } from "./datasets";

function columnRow(column: ExportDataset["columns"][number]): string {
  const values = column.values ? ` Values: ${column.values.join(", ")}.` : "";
  return `| \`${column.name}\` | ${column.type} | ${column.derived ? "yes" : ""} | ${column.description}${values} |`;
}

function datasetSection(dataset: ExportDataset): string {
  const file = `data/${dataset.id}.csv`;
  const scope = dataset.downloadable
    ? "Offered as its own download and included in the full backup."
    : "Included in the full backup only.";

  return [
    `## ${dataset.label}`,
    "",
    dataset.description,
    "",
    `File: \`${file}\` — ${dataset.sensitivity === "financial" ? "financial data" : "records"}. ${scope}`,
    "",
    "| Column | Type | Derived | Description |",
    "| --- | --- | --- | --- |",
    ...dataset.columns.map(columnRow),
    "",
  ].join("\n");
}

/** The whole `SCHEMA.md` document. `generatedAt` is injectable only for tests. */
export function buildSchemaMarkdown(generatedAt: Date = new Date()): string {
  return [
    "# Finvoyce data export schema",
    "",
    `Generated ${generatedAt.toISOString()}.`,
    "",
    "Every CSV in this archive is RFC 4180: comma-separated, CRLF line endings, " +
      "UTF-8 with a leading byte-order mark (so Excel on Windows reads it correctly), " +
      "double-quote escaping, and a leading apostrophe on any field a spreadsheet " +
      "would otherwise read as a formula (`=`, `+`, `-`, `@`).",
    "",
    "Money columns are exact decimal strings in **major units** (`\"1234.50\"`, never " +
      "a float), always paired with a `currency` column. `uuid` columns are the primary " +
      "keys other files' foreign-key columns reference — join on them to rebuild the " +
      "relationships. A `derived` column is computed for the export and is not a stored " +
      "database column.",
    "",
    "Uploaded images referenced by `brand_assets.storage_path` and `attachments.storage_path` " +
      "are under `assets/brand/` and `assets/attachments/` in this archive, named by that path.",
    "",
    ...EXPORT_DATASETS.map(datasetSection),
  ].join("\n");
}
