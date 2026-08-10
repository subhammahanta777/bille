/**
 * `GET /api/documents/[id]/pdf` — download a document as a PDF (§4.2).
 *
 * Mirrors `src/app/api/brand/[assetId]/route.ts` and
 * `src/app/(app)/expenses/receipts/[attachmentId]/route.ts`: four checks
 * before a byte is produced —
 *
 *  1. signed in and holding `view_document` — anyone who can see a document
 *     may also download it, the same rule the detail page already applies;
 *  2. the id is shaped like a uuid, so a malformed one never reaches a query;
 *  3. `buildDocumentRenderModel` loads the document (and resolves its theme
 *     and logo) *from the database*, never from the request;
 *  4. the render itself goes through `renderDocumentPdf` — the exact same
 *     component tree and theme the on-screen preview uses (§5.1.3), so the
 *     file this endpoint streams is never a second implementation to drift.
 *
 * Everything that fails answers 404, not 403: whether a given id exists is
 * itself information a caller with no access has no business learning.
 */

import { can, getCurrentUser } from "@/lib/auth";
import { documentFilename } from "@/lib/render/format";
import { DOCUMENT_TYPE_META } from "@/lib/documents/types";
import { RenderBusyError, renderDocumentPdf } from "@/lib/render/render";
import { buildDocumentRenderModel } from "@/lib/render/view";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function notFound(): Response {
  return new Response("Not found", {
    status: 404,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

/** `Buffer` is a view into Node's memory; `Response` gets its own copy. */
function toResponseBody(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

export async function GET(
  _request: Request,
  context: RouteContext<"/api/documents/[id]/pdf">,
): Promise<Response> {
  const user = await getCurrentUser();
  if (!user || !can(user, "view_document")) return notFound();

  const { id } = await context.params;
  if (!UUID_PATTERN.test(id)) return notFound();

  // Scoped to the caller's own business: `view_document` is true for every
  // active role, so it answers "may this user read documents", not "may this
  // user read *this* document". Without the businessId scope the handler would
  // stream any tenant's PDF to any signed-in user who knows its id.
  const model = await buildDocumentRenderModel(id, { businessId: user.businessId });
  if (!model) return notFound();

  let pdf: Buffer;
  try {
    pdf = await renderDocumentPdf(model);
  } catch (error) {
    // A full renderer is "come back in a second", not "this document is
    // broken". 503 + retry-after says so to a browser, a monitor and whoever
    // is reading the logs; 502 would send all three looking for a bug.
    if (error instanceof RenderBusyError) {
      return new Response(error.message, {
        status: 503,
        headers: { "content-type": "text/plain; charset=utf-8", "retry-after": "5" },
      });
    }
    console.error("PDF render failed", { documentId: id, error });
    return new Response("The PDF could not be generated.", {
      status: 502,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }

  const filename = documentFilename(
    DOCUMENT_TYPE_META[model.view.documentType].label,
    model.view.number,
  );

  return new Response(toResponseBody(pdf), {
    status: 200,
    headers: {
      "content-type": "application/pdf",
      "content-length": String(pdf.byteLength),
      "content-disposition": `attachment; filename="${filename}"`,
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store, max-age=0",
      "referrer-policy": "no-referrer",
    },
  });
}
