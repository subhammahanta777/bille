import "server-only";

/**
 * The full backup archive (§5.1.4, §6): every dataset as CSV, every uploaded
 * brand asset and attachment file, and the schema that explains both — zipped
 * and streamed, never assembled in memory.
 *
 * §5.1.4 is explicit that branding must survive a restore, not just the
 * `brand_assets` *rows* — a restored database pointing `storage_path` at
 * files nobody has is a broken restore wearing a green checkmark. So the
 * image bytes travel in the same archive as the row that describes them,
 * under `assets/brand/<storage_path>`, and `assets/attachments/<storage_path>`
 * for receipts and document files for the same reason.
 *
 * `requirePermission("export_data")` runs once, synchronously ahead of the
 * generator this returns — before a single dataset query or file read starts
 * — so a denied caller gets nothing, not a truncated stream.
 */

import { eq } from "drizzle-orm";

import { db } from "@/db/client";
import { attachments, brandAssets } from "@/db/schema";
import { requirePermission } from "@/lib/auth/rbac";
import { readBrandFile } from "@/lib/brand/storage";
import { readReceiptFile } from "@/lib/expenses/storage";

import { streamCsvChunks } from "./csv-stream";
import { EXPORT_DATASETS } from "./datasets";
import { EXPORT_ROW_SOURCES } from "./rows";
import { buildSchemaMarkdown } from "./schema-doc";
import { zipStream, type ZipEntryInput } from "./zip";

const encoder = new TextEncoder();

function textEntry(name: string, text: string): ZipEntryInput {
  return { name, data: [encoder.encode(text)] };
}

async function* datasetEntries(): AsyncGenerator<ZipEntryInput> {
  for (const dataset of EXPORT_DATASETS) {
    const source = EXPORT_ROW_SOURCES[dataset.id];
    yield { name: `data/${dataset.id}.csv`, data: streamCsvChunks(dataset, source()) };
  }
}

/** Missing files are skipped, not fatal — an orphaned row must not sink the whole backup. */
async function* brandAssetEntries(businessId: string): AsyncGenerator<ZipEntryInput> {
  const rows = await db
    .select({ storagePath: brandAssets.storagePath })
    .from(brandAssets)
    .where(eq(brandAssets.businessId, businessId));
  for (const row of rows) {
    const bytes = await readBrandFile(row.storagePath);
    if (!bytes) continue;
    yield { name: `assets/brand/${row.storagePath}`, data: [bytes] };
  }
}

async function* attachmentEntries(businessId: string): AsyncGenerator<ZipEntryInput> {
  const rows = await db
    .select({ storagePath: attachments.storagePath })
    .from(attachments)
    .where(eq(attachments.businessId, businessId));
  for (const row of rows) {
    try {
      const bytes = await readReceiptFile(row.storagePath);
      yield { name: `assets/attachments/${row.storagePath}`, data: [bytes] };
    } catch {
      // The row survived its file (a half-copied backup, a pruned disk). Skip it.
      continue;
    }
  }
}

function manifestEntry(generatedAt: Date): ZipEntryInput {
  const manifest = {
    generatedAt: generatedAt.toISOString(),
    format: "bille-backup-v1",
    datasets: EXPORT_DATASETS.map((d) => ({ id: d.id, file: `data/${d.id}.csv` })),
    assets: ["assets/brand/", "assets/attachments/"],
    schema: "SCHEMA.md",
  };
  return textEntry("manifest.json", JSON.stringify(manifest, null, 2));
}

async function* backupEntries(generatedAt: Date, businessId: string): AsyncGenerator<ZipEntryInput> {
  yield manifestEntry(generatedAt);
  yield textEntry("SCHEMA.md", buildSchemaMarkdown(generatedAt));
  yield* datasetEntries();
  yield* brandAssetEntries(businessId);
  yield* attachmentEntries(businessId);
}

/**
 * The archive, as a stream of `Buffer` chunks ready to hand to a `Response`
 * body. Guarded on `export_data` before any entry is produced. `datasetEntries`
 * scopes itself per-dataset through `EXPORT_ROW_SOURCES` (see `rows.ts`); the
 * asset entries here are scoped on the caller's own `businessId` for the same
 * reason.
 */
export async function createBackupArchive(): Promise<AsyncGenerator<Buffer>> {
  const user = await requirePermission("export_data");
  return zipStream(backupEntries(new Date(), user.businessId));
}

/** `bille-backup-2026-04-14.zip` — stable, sortable, unambiguous. */
export function backupFilename(generatedAt: Date = new Date()): string {
  return `bille-backup-${generatedAt.toISOString().slice(0, 10)}.zip`;
}
