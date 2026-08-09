"use server";

/**
 * Two very different kinds of mutation live here on purpose.
 *
 * `createPublicLinkAction` is issued by a signed-in user (an owner or team
 * member sharing a document) and is gated by RBAC like every other action in
 * the app. `respondToEstimateAction` is issued by an anonymous client with no
 * session at all — its authority is the token, not a permission check, which
 * is exactly why it lives in `src/lib/public-links` rather than being bolted
 * onto `src/lib/documents/actions.ts#setEstimateOutcomeAction` (RBAC-gated,
 * and rightly so for every other caller).
 */

import { refresh } from "next/cache";
import { eq } from "drizzle-orm";

import { db } from "@/db/client";
import { documents } from "@/db/schema";
import { env } from "@/env";
import {
  assertOwnedByCurrentBusiness,
  isAuthorizationError,
  isResourceNotFoundError,
  requirePermission,
} from "@/lib/auth";
import { record as recordAudit } from "@/lib/audit/log";
import { isUuid } from "@/lib/documents/types";

import { signPublicLinkToken, verifyPublicLinkToken, type CreatePublicLinkResult } from "./token";

/* -------------------------------------------------------------------------- */
/* Minting a link (signed-in, RBAC-gated)                                    */
/* -------------------------------------------------------------------------- */

/**
 * Builds a `/pay/[token]` URL for one document. `send_document` is the guard
 * — sharing a payable, client-facing link is a send-shaped action, the same
 * bar the "Send…" button already clears.
 *
 * Not yet called from any screen: `src/components/documents/**` is owned by
 * another phase. This is the function that screen wires up to a "Copy public
 * link" control once it does.
 */
export async function createPublicLinkAction(
  documentId: string,
  expiresInDays: number | null = null,
): Promise<CreatePublicLinkResult> {
  try {
    await requirePermission("send_document");
  } catch (error) {
    if (isAuthorizationError(error)) return { ok: false, message: error.message };
    throw error;
  }

  if (!isUuid(documentId)) return { ok: false, message: "Unknown document." };

  const [document] = await db
    .select({ status: documents.status, businessId: documents.businessId })
    .from(documents)
    .where(eq(documents.id, documentId))
    .limit(1);
  if (!document) return { ok: false, message: "That document could not be found." };
  try {
    await assertOwnedByCurrentBusiness(document.businessId);
  } catch (error) {
    if (isResourceNotFoundError(error)) {
      return { ok: false, message: "That document could not be found." };
    }
    throw error;
  }
  if (document.status === "draft") {
    return { ok: false, message: "Issue this document before sharing a link to it." };
  }

  const token = signPublicLinkToken(documentId, expiresInDays);
  const url = `${env.APP_URL.replace(/\/+$/, "")}/pay/${token}`;
  const expiresAt =
    expiresInDays && expiresInDays > 0
      ? new Date(Date.now() + expiresInDays * 86_400_000).toISOString()
      : null;

  await recordAudit({
    entityType: "documents",
    entityId: documentId,
    action: "updated",
    summary: expiresAt
      ? `Public payment link created (expires ${expiresAt.slice(0, 10)}).`
      : "Public payment link created.",
  });

  return { ok: true, url, expiresAt };
}

/* -------------------------------------------------------------------------- */
/* Estimate response (anonymous, token-gated)                                */
/* -------------------------------------------------------------------------- */

/**
 * The client's answer to an estimate. Token-gated, not RBAC-gated — there is
 * no signed-in user on this path. Mirrors
 * `src/lib/documents/actions.ts#setEstimateOutcomeAction`'s write exactly
 * (same status values, same audit action) but cannot call it directly: that
 * function opens with `requirePermission("edit_document")`, which a client
 * with no account can never satisfy and must never be asked to.
 */
export async function respondToEstimateAction(
  token: string,
  outcome: "accepted" | "declined",
): Promise<void> {
  const grant = verifyPublicLinkToken(token);
  if (!grant) throw new Error("This link is no longer valid.");

  const [document] = await db
    .select({ id: documents.id, businessId: documents.businessId, documentType: documents.documentType, status: documents.status })
    .from(documents)
    .where(eq(documents.id, grant.documentId))
    .limit(1);

  if (!document || document.documentType !== "estimate") {
    throw new Error("This link is no longer valid.");
  }
  if (document.status !== "sent") {
    throw new Error(
      document.status === outcome
        ? `This estimate has already been ${outcome}.`
        : "This estimate can no longer be responded to.",
    );
  }

  await db
    .update(documents)
    .set({ status: outcome, updatedAt: new Date() })
    .where(eq(documents.id, document.id));

  await recordAudit({
    businessId: document.businessId,
    entityType: "documents",
    entityId: document.id,
    action: "status_changed",
    summary:
      outcome === "accepted"
        ? "Estimate accepted by the client via the public link."
        : "Estimate declined by the client via the public link.",
    userId: null,
  });

  refresh();
}
