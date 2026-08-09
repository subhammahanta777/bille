/**
 * `GET /expenses/receipts/[attachmentId]` — the only way to read a receipt.
 *
 * Uploaded files live outside `public/`, so there is no URL that maps to a file
 * on disk. This handler is the whole access path, and it does four things in
 * order before a single byte is read:
 *
 *  1. checks the session and the `view_financials` permission — an accountant
 *     may read receipts, a signed-out request may not;
 *  2. shape-checks the id, so a malformed one never reaches a `uuid` column;
 *  3. loads the attachment row and takes the storage path *from the database*,
 *     never from the request;
 *  4. resolves that path inside the upload root, refusing anything that would
 *     escape it (`resolveStoredPath`).
 *
 * Everything that fails answers 404 rather than 403: whether a given attachment
 * id exists is itself information, and the caller has no business knowing.
 *
 * The response is `Content-Type` from the *sniffed* type stored at upload time,
 * plus `nosniff`, so the browser cannot be talked into treating a receipt as
 * something executable. Caching is private — a shared cache must never hold a
 * receipt.
 */

import { can, getCurrentUser } from "@/lib/auth";
import { getExpenseReceiptForDownload } from "@/lib/expenses/queries";
import { ReceiptStorageError, contentDispositionValue } from "@/lib/expenses/receipts";
import { readReceiptFile } from "@/lib/expenses/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Copies the bytes into a standalone `ArrayBuffer`.
 *
 * Node's `readFile` hands back a `Buffer`, which for small reads is a *view*
 * into a shared pool — handing its backing store to `Response` would publish
 * whatever else is in that pool. The copy is bounded by the 10 MB upload limit.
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
  context: RouteContext<"/expenses/receipts/[attachmentId]">,
): Promise<Response> {
  const user = await getCurrentUser();
  if (!can(user, "view_financials")) return notFound();

  const { attachmentId } = await context.params;
  if (!UUID_PATTERN.test(attachmentId)) return notFound();

  const receipt = await getExpenseReceiptForDownload(attachmentId);
  if (!receipt) return notFound();

  let bytes: Uint8Array;
  try {
    bytes = await readReceiptFile(receipt.storagePath);
  } catch (error) {
    if (error instanceof ReceiptStorageError) {
      // The row survived its file — a restored database, a half-copied backup.
      console.error("Receipt file missing on disk", {
        attachmentId: receipt.id,
        message: error.message,
      });
      return notFound();
    }
    throw error;
  }

  return new Response(toResponseBody(bytes), {
    status: 200,
    headers: {
      "content-type": receipt.mimeType,
      "content-length": String(bytes.byteLength),
      "content-disposition": contentDispositionValue(receipt.originalFilename),
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store, max-age=0",
      "referrer-policy": "no-referrer",
    },
  });
}
