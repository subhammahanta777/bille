/**
 * `GET /api/brand/[assetId]` — the only way to read an uploaded brand asset.
 *
 * Mirrors `src/app/(app)/expenses/receipts/[attachmentId]/route.ts`: uploaded
 * files live outside `public/`, so there is no URL that maps straight to a
 * file on disk. This handler is the whole access path, and it does the same
 * five things in order before a single byte is read:
 *
 *  1. checks the session — signed out gets 404, not 403, because whether a
 *     given asset id exists is itself information the caller has no business
 *     knowing;
 *  2. shape-checks the id, so a malformed one never reaches a `uuid` column;
 *  3. loads the row and takes the storage path *from the database*, never
 *     from the request;
 *  4. checks the row's `business_id` against the caller's own — signed in but
 *     to a *different* business gets exactly the same 404 as step 1, so a
 *     guessed or enumerated id belonging to another tenant is indistinguishable
 *     from one that never existed (see `assertOwnedByCurrentBusiness`);
 *  5. `readBrandFile` resolves that path inside the upload root and refuses
 *     anything that would escape it.
 *
 * No permission beyond "signed in, to the owning business" is required:
 * `src/lib/brand/resolve.ts` treats the logo as unprivileged branding
 * configuration within a tenant, the same call the PDF renderer and
 * recurring-invoice generator already make (scoped there by the document's own
 * `business_id`, not a session — see that module for why).
 *
 * `Content-Type` is the *sniffed* type recorded at upload time, plus
 * `nosniff`, and caching is private — a shared cache must never hold a logo
 * that was since replaced or removed.
 */

import { getCurrentUser, isResourceNotFoundError, assertOwnedByCurrentBusiness } from "@/lib/auth";
import { db } from "@/db/client";
import { brandAssets } from "@/db/schema";
import { eq } from "drizzle-orm";
import { readBrandFile } from "@/lib/brand/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Copies the bytes into a standalone `ArrayBuffer` — Node's `readFile` hands
 * back a `Buffer`, which for small reads is a view into a shared pool, and
 * handing that pool to `Response` would publish whatever else is in it. The
 * copy is bounded by `MAX_RASTER_BYTES` (2 MiB), so this is never large.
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
  context: RouteContext<"/api/brand/[assetId]">,
): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) return notFound();

  const { assetId } = await context.params;
  if (!UUID_PATTERN.test(assetId)) return notFound();

  const [asset] = await db.select().from(brandAssets).where(eq(brandAssets.id, assetId)).limit(1);
  if (!asset) return notFound();

  try {
    await assertOwnedByCurrentBusiness(asset.businessId);
  } catch (error) {
    if (isResourceNotFoundError(error)) return notFound();
    throw error;
  }

  const bytes = await readBrandFile(asset.storagePath);
  if (!bytes) {
    // The row survived its file — a restored database, a half-copied backup.
    console.error("Brand asset file missing on disk", { assetId: asset.id });
    return notFound();
  }

  return new Response(toResponseBody(bytes), {
    status: 200,
    headers: {
      "content-type": asset.mimeType,
      "content-length": String(bytes.byteLength),
      "content-disposition": `inline; filename="${asset.originalFilename.replace(/[\r\n"]/g, "")}"`,
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store, max-age=0",
      "referrer-policy": "no-referrer",
    },
  });
}
