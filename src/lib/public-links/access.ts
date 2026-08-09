import "server-only";

/**
 * The one gate every `/pay/[token]` route calls before it touches a document.
 *
 * Verifies the token, then loads *only* the document the token names — never
 * a list, never a lookup by anything else the caller supplies. A forged or
 * expired token and an unknown document id come back identically (`null`):
 * whether a given link ever pointed at a real document is not information a
 * caller with an invalid token has any business learning, the same rule
 * `src/app/api/documents/[id]/pdf/route.ts` applies to a signed-in caller with
 * no permission.
 */

import { eq } from "drizzle-orm";

import { db } from "@/db/client";
import { documents } from "@/db/schema";
import { buildDocumentRenderModel } from "@/lib/render/view";
import type { DocumentRenderModel } from "@/lib/render/types";

import { verifyPublicLinkToken } from "./token";

export interface PublicDocumentAccess {
  documentId: string;
  /**
   * The document's owning tenant, resolved from the document row itself —
   * there is no session on this path, so this (not `currentBusinessId()`) is
   * what every downstream tenant-scoped lookup (settings, payments) must
   * filter by.
   */
  businessId: string;
  model: DocumentRenderModel;
}

export async function resolvePublicDocument(
  token: string | null | undefined,
): Promise<PublicDocumentAccess | null> {
  const grant = verifyPublicLinkToken(token);
  if (!grant) return null;

  // `DocumentRenderModel` carries no `businessId` (it's render/view.ts's
  // shape, out of scope here), so it's fetched directly off the one row the
  // token names.
  const [row] = await db
    .select({ businessId: documents.businessId })
    .from(documents)
    .where(eq(documents.id, grant.documentId))
    .limit(1);
  if (!row) return null;

  const model = await buildDocumentRenderModel(grant.documentId);
  if (!model) return null;

  // A draft has never been issued or sent to anyone. A link that somehow
  // resolves to one — a stale token minted before an edit, a bug on the
  // minting side — must not show it.
  if (model.view.status === "draft") return null;

  return { documentId: grant.documentId, businessId: row.businessId, model };
}
