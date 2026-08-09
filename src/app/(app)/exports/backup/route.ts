/**
 * `GET /exports/backup` — the full backup archive (§5.1.4, §6): every
 * dataset, every uploaded brand asset and attachment, `SCHEMA.md`, zipped and
 * streamed.
 */

import { Readable } from "node:stream";

import { isAuthorizationError } from "@/lib/auth";
import { backupFilename, createBackupArchive } from "@/lib/export/backup";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  let archive: AsyncGenerator<Buffer>;
  try {
    // Awaited here, not inside the stream body: `createBackupArchive` checks
    // `export_data` before returning anything, so denial produces a real 403
    // rather than a zip that stops thirty bytes in.
    archive = await createBackupArchive();
  } catch (error) {
    if (isAuthorizationError(error)) {
      return new Response(error.message, { status: 403, headers: { "content-type": "text/plain; charset=utf-8" } });
    }
    throw error;
  }

  const stream = Readable.toWeb(Readable.from(archive)) as ReadableStream<Uint8Array>;

  return new Response(stream, {
    status: 200,
    headers: {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${backupFilename()}"`,
      "cache-control": "private, no-store, max-age=0",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    },
  });
}
