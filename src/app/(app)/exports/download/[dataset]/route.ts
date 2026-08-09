/**
 * `GET /exports/download/[dataset]` — one dataset, streamed as CSV.
 *
 * Only the datasets `datasets.ts` marks `downloadable` are reachable this
 * way — the rest (numbering sequences, users, recurring line items, ...)
 * exist to make the *backup* archive complete but are not offered as a
 * one-off download, matching `ExportDataset.downloadable`'s own doc comment.
 *
 * `requireExportAccess()` runs and is awaited *before* the `Response` is
 * built, so a team member hitting this URL directly gets a real 403, not a
 * 200 that stops after the header row.
 */

import { isAuthorizationError } from "@/lib/auth";
import { CSV_CONTENT_TYPE } from "@/lib/export/csv";
import { csvReadableStream } from "@/lib/export/csv-stream";
import { EXPORT_DATASETS_BY_ID, isExportDatasetId } from "@/lib/export/datasets";
import { EXPORT_ROW_SOURCES, requireExportAccess } from "@/lib/export/rows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function notFound(): Response {
  return new Response("Not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
}

export async function GET(
  _request: Request,
  context: RouteContext<"/exports/download/[dataset]">,
): Promise<Response> {
  const { dataset: datasetId } = await context.params;
  if (!isExportDatasetId(datasetId)) return notFound();

  const dataset = EXPORT_DATASETS_BY_ID[datasetId];
  if (!dataset.downloadable) return notFound();

  try {
    await requireExportAccess();
  } catch (error) {
    if (isAuthorizationError(error)) {
      return new Response(error.message, { status: 403, headers: { "content-type": "text/plain; charset=utf-8" } });
    }
    throw error;
  }

  const stream = csvReadableStream(dataset, EXPORT_ROW_SOURCES[datasetId]());

  return new Response(stream, {
    status: 200,
    headers: {
      "content-type": CSV_CONTENT_TYPE,
      "content-disposition": `attachment; filename="${dataset.id}.csv"`,
      "cache-control": "private, no-store, max-age=0",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    },
  });
}
