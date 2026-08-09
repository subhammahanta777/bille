/**
 * `GET /exports/documents/[documentId]/pdf` — one document, rendered to PDF
 * through the shared renderer (§4.2 "download as PDF").
 *
 * Gated on `view_document`, not `export_data` — see `src/lib/export/pdf.ts`'s
 * module comment for why a single document's own PDF is not the "financial
 * data export" §6 restricts to the owner and the accountant.
 *
 * Answers 404 for both "no such document" and "malformed id" — which one it
 * was is not information a caller needs — and 403 only for "signed in, but
 * not allowed to be here at all", which `view_document` never actually
 * produces today (every active role holds it) but the route still handles it
 * rather than assume the permission matrix never changes.
 */

import { isAuthorizationError } from "@/lib/auth";
import { isUuid } from "@/lib/documents/types";
import { renderDocumentPdf } from "@/lib/export/pdf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function notFound(): Response {
  return new Response("Not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
}

/** Copies into a standalone `ArrayBuffer` — see the receipts route for why. */
function toResponseBody(bytes: Buffer): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

export async function GET(
  _request: Request,
  context: RouteContext<"/exports/documents/[documentId]/pdf">,
): Promise<Response> {
  const { documentId } = await context.params;
  if (!isUuid(documentId)) return notFound();

  let result: Awaited<ReturnType<typeof renderDocumentPdf>>;
  try {
    result = await renderDocumentPdf(documentId);
  } catch (error) {
    if (isAuthorizationError(error)) {
      return new Response(error.message, { status: 403, headers: { "content-type": "text/plain; charset=utf-8" } });
    }
    throw error;
  }
  if (!result) return notFound();

  return new Response(toResponseBody(result.bytes), {
    status: 200,
    headers: {
      "content-type": "application/pdf",
      "content-length": String(result.bytes.byteLength),
      "content-disposition": `attachment; filename="${result.filename}"`,
      "cache-control": "private, no-store, max-age=0",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    },
  });
}
