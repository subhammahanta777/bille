/**
 * `GET /pay/[token]/pdf` — download the one document a public link names.
 *
 * Token-gated twin of `src/app/api/documents/[id]/pdf/route.ts`: same four
 * checks, same "everything that fails answers 404, not a reason" rule, same
 * renderer. The only difference is the gate — a verified token instead of a
 * signed-in session with `view_document`.
 */

import { DOCUMENT_TYPE_META } from "@/lib/documents/types";
import { resolvePublicDocument } from "@/lib/public-links/access";
import { documentFilename } from "@/lib/render/format";
import { RenderBusyError, renderDocumentPdf } from "@/lib/render/render";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
  context: RouteContext<"/pay/[token]/pdf">,
): Promise<Response> {
  const { token } = await context.params;
  const access = await resolvePublicDocument(token);
  if (!access) return notFound();

  let pdf: Buffer;
  try {
    pdf = await renderDocumentPdf(access.model);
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
    console.error("Public PDF render failed", { documentId: access.documentId, error });
    return new Response("The PDF could not be generated.", {
      status: 502,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }

  const filename = documentFilename(
    DOCUMENT_TYPE_META[access.model.view.documentType].label,
    access.model.view.number,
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
