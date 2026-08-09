/**
 * `GET /documents/attachments/[attachmentId]` — the only way to read a
 * document attachment.
 *
 * Mirrors `/expenses/receipts/[attachmentId]`: uploaded files live outside
 * `public/`, so this handler is the whole access path. It checks the session
 * and the `view_document` permission, shape-checks the id, loads the
 * attachment row (which also scopes it to the caller's business and to a
 * document rather than an expense — see
 * `getDocumentAttachmentForDownload`), and only then resolves the storage
 * path and reads bytes. Everything that fails answers 404 rather than 403:
 * whether a given attachment id exists is itself information the caller has
 * no business knowing.
 */

import { can, getCurrentUser } from "@/lib/auth";
import { readAttachmentFile } from "@/lib/documents/attachment-storage";
import { getDocumentAttachmentForDownload } from "@/lib/documents/queries";
import { ReceiptStorageError, contentDispositionValue } from "@/lib/expenses/receipts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Copies the bytes into a standalone `ArrayBuffer` — `readFile` can hand back
 * a `Buffer` that is a view into a shared pool, and handing that pool to
 * `Response` would publish whatever else is in it.
 */
function toResponseBody(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

function notFound(): Response {
  return new Response("Not found", {
    status: 404,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

export async function GET(
  _request: Request,
  context: RouteContext<"/documents/attachments/[attachmentId]">,
): Promise<Response> {
  const user = await getCurrentUser();
  if (!can(user, "view_document")) return notFound();

  const { attachmentId } = await context.params;
  if (!UUID_PATTERN.test(attachmentId)) return notFound();

  const attachment = await getDocumentAttachmentForDownload(attachmentId);
  if (!attachment) return notFound();

  let bytes: Uint8Array;
  try {
    bytes = await readAttachmentFile(attachment.storagePath);
  } catch (error) {
    if (error instanceof ReceiptStorageError) {
      // The row survived its file — a restored database, a half-copied backup.
      console.error("Document attachment file missing on disk", {
        attachmentId: attachment.id,
        message: error.message,
      });
      return notFound();
    }
    throw error;
  }

  return new Response(toResponseBody(bytes), {
    status: 200,
    headers: {
      "content-type": attachment.mimeType,
      "content-length": String(bytes.byteLength),
      "content-disposition": contentDispositionValue(attachment.originalFilename),
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store, max-age=0",
      "referrer-policy": "no-referrer",
    },
  });
}
