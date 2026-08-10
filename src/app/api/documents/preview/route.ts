/**
 * `POST /api/documents/preview` — the live sheet beside the editor.
 *
 * Takes the editor's unsaved input and answers with the *same HTML* the public
 * `/pay/[token]` page and the PDF renderer produce (§5.1.3). Nothing is written
 * and nothing is read by id alone: every lookup downstream is scoped to the
 * caller's own business.
 *
 * Two deliberate behaviours:
 *
 *  - **204, not 400, for input that does not yet validate.** The body arrives
 *    on a keystroke debounce, so a half-typed "1." or an empty currency box is
 *    the normal case, not an error. Answering "nothing new" lets the browser
 *    keep the last good sheet on screen instead of flashing a failure at
 *    someone who is mid-word.
 *  - **The number is resolved here, never accepted from the request.** An
 *    invoice number is the one thing on the sheet a caller must not be able to
 *    dictate, even in a preview only they will see.
 */

import { can, getCurrentUser } from "@/lib/auth";
import { peekNextNumber } from "@/lib/documents/numbering";
import { documentDraftInputSchema } from "@/lib/documents/schema";
import { documentNumberForBusiness } from "@/lib/documents/queries";
import { renderDocumentHtml } from "@/lib/render/render";
import { buildEditorRenderModel } from "@/lib/render/view";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The editor's own zod maxima bound every *field*, but not the raw body — a
 * caller could still post megabytes of lines to make the server parse them.
 * 256 KB is comfortably above the largest document the editor can build.
 */
const MAX_BODY_BYTES = 256 * 1024;

function nothingNew(): Response {
  return new Response(null, { status: 204 });
}

export async function POST(request: Request): Promise<Response> {
  const user = await getCurrentUser();
  // Whoever may raise or amend a document may see what it will look like.
  if (!user || !(can(user, "create_document") || can(user, "edit_document"))) {
    return new Response("Not found", {
      status: 404,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }

  const body = await request.text();
  if (body.length > MAX_BODY_BYTES) return nothingNew();

  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return nothingNew();
  }

  const envelope = json as { documentId?: unknown; payload?: unknown } | null;
  const parsed = documentDraftInputSchema.safeParse(envelope?.payload);
  if (!parsed.success) return nothingNew();

  const documentId =
    typeof envelope?.documentId === "string" && UUID_PATTERN.test(envelope.documentId)
      ? envelope.documentId
      : null;

  try {
    const existingNumber = documentId
      ? await documentNumberForBusiness(documentId, user.businessId)
      : null;

    const model = await buildEditorRenderModel(parsed.data, {
      businessId: user.businessId,
      number: existingNumber ?? (await peekNextNumber(parsed.data.documentType, user.businessId)),
      createdByName: user.name,
    });

    const html = await renderDocumentHtml(model);

    return new Response(html, {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "x-content-type-options": "nosniff",
        "cache-control": "private, no-store, max-age=0",
        "referrer-policy": "no-referrer",
      },
    });
  } catch (error) {
    // `totalsFor` throws on figures the money engine cannot parse, which is
    // ordinary mid-typing traffic — the browser keeps its last good sheet.
    console.error("Document preview render failed", { userId: user.id, error });
    return nothingNew();
  }
}
