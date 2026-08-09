/**
 * `POST /api/v1/integrations/xero/sync` — owner session.
 *
 * Body `{ "documentId": "…" }` syncs one invoice; `{ "all": true }` runs
 * `syncPendingInvoices`, which is safe to call repeatedly — see the module
 * note in `src/lib/integrations/xero/sync.ts` on idempotency and resumability.
 */

import { NextResponse } from "next/server";

import { requireOwner } from "@/lib/auth";
import { isAuthorizationError } from "@/lib/auth/rbac";
import { badRequest, forbidden } from "@/lib/api/errors";
import { syncDocumentToXero, syncPendingInvoices } from "@/lib/integrations/xero/sync";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  let user;
  try {
    user = await requireOwner();
  } catch (error) {
    if (isAuthorizationError(error)) return forbidden(error.message);
    throw error;
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return badRequest("Request body must be valid JSON.");
  }

  const body = (payload && typeof payload === "object" ? payload : {}) as Record<string, unknown>;

  if (body.all === true) {
    const results = await syncPendingInvoices(user.businessId);
    return NextResponse.json({ results });
  }

  if (typeof body.documentId === "string" && body.documentId) {
    const result = await syncDocumentToXero(user.businessId, body.documentId);
    return NextResponse.json(result);
  }

  return badRequest('Send { "documentId": "…" } or { "all": true }.');
}
