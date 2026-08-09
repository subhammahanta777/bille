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

import { buildDocumentRenderModel } from "@/lib/render/view";
import type { DocumentRenderModel } from "@/lib/render/types";

import { verifyPublicLinkToken } from "./token";

export interface PublicDocumentAccess {
  documentId: string;
  model: DocumentRenderModel;
}

export async function resolvePublicDocument(
  token: string | null | undefined,
): Promise<PublicDocumentAccess | null> {
  const grant = verifyPublicLinkToken(token);
  if (!grant) return null;

  const model = await buildDocumentRenderModel(grant.documentId);
  if (!model) return null;

  // A draft has never been issued or sent to anyone. A link that somehow
  // resolves to one — a stale token minted before an edit, a bug on the
  // minting side — must not show it.
  if (model.view.status === "draft") return null;

  return { documentId: grant.documentId, model };
}
