/**
 * `POST/DELETE /api/v1/integrations/xero/credentials` — owner session.
 *
 * The Client ID / Client Secret entered here always come from the request
 * body the owner submits — never invented, never defaulted from an env var.
 * The redirect URI to register in the Xero app is reported back so the owner
 * can copy it in without guessing (`xeroRedirectUri()`).
 */

import { NextResponse } from "next/server";

import { requireOwner } from "@/lib/auth";
import { isAuthorizationError } from "@/lib/auth/rbac";
import { badRequest, forbidden } from "@/lib/api/errors";
import { clearXeroCredentials, writeXeroCredentials } from "@/lib/integrations/xero/credential-store";
import { clearXeroTokenSet } from "@/lib/integrations/xero/token-store";
import { xeroRedirectUri } from "@/lib/integrations/xero/oauth";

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
  const clientId = typeof body.clientId === "string" ? body.clientId.trim() : "";
  const clientSecret = typeof body.clientSecret === "string" ? body.clientSecret.trim() : "";

  if (!clientId || !clientSecret) {
    return badRequest("Both clientId and clientSecret are required.");
  }

  const { encrypted } = await writeXeroCredentials(user.businessId, { clientId, clientSecret });

  return NextResponse.json({
    ok: true,
    encrypted,
    redirectUri: xeroRedirectUri(),
    warning: encrypted
      ? undefined
      : "API_SECRET_KEY is not set, so the client secret was stored as plain text. Set API_SECRET_KEY to encrypt it at rest.",
  });
}

/** Clears the stored credentials and any live connection, since a token set is useless without them. */
export async function DELETE(): Promise<Response> {
  let user;
  try {
    user = await requireOwner();
  } catch (error) {
    if (isAuthorizationError(error)) return forbidden(error.message);
    throw error;
  }

  await clearXeroCredentials(user.businessId);
  await clearXeroTokenSet(user.businessId);

  return new Response(null, { status: 204 });
}
