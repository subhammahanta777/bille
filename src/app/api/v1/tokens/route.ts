/**
 * `GET/POST /api/v1/tokens` — API token management.
 *
 * Unlike every other route under `/api/v1`, this one authenticates with the
 * **owner's session cookie** (`requireOwner`, same guard the rest of the app
 * uses), not a bearer token — an API token cannot be used to mint itself, and
 * §3 reserves this kind of account-wide control to the owner. There is no
 * settings page linked to this yet (this build owns `src/app/api/v1/**` only,
 * not the settings UI); it is reachable by URL, the same interim state
 * `/import` documents for the migration wizard, until the settings-owning
 * agent wires up a screen.
 */

import { NextResponse } from "next/server";

import { requireOwner } from "@/lib/auth";
import { isAuthorizationError } from "@/lib/auth/rbac";
import { badRequest, forbidden } from "@/lib/api/errors";
import { createApiToken, listApiTokens } from "@/lib/api/token-store";
import { API_SCOPES, isApiScope } from "@/lib/api/scopes";

export const dynamic = "force-dynamic";

/** Never echoes `tokenHash` — only what the owner needs to recognise a token in a list. */
function publicView(record: Awaited<ReturnType<typeof listApiTokens>>[number]) {
  return {
    id: record.id,
    name: record.name,
    suffix: record.suffix,
    scopes: record.scopes,
    createdAt: record.createdAt,
    createdByName: record.createdByName,
    lastUsedAt: record.lastUsedAt,
    revokedAt: record.revokedAt,
  };
}

export async function GET(): Promise<Response> {
  let user;
  try {
    user = await requireOwner();
  } catch (error) {
    if (isAuthorizationError(error)) return forbidden(error.message);
    throw error;
  }

  const tokens = await listApiTokens(user.businessId);
  return NextResponse.json({ data: tokens.map(publicView) });
}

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
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (name === "" || name.length > 120) {
    return badRequest("Give the token a name (1-120 characters), e.g. \"Online store\".");
  }

  const scopesRaw = Array.isArray(body.scopes) ? body.scopes : [];
  const scopes = [...new Set(scopesRaw.filter(isApiScope))];
  if (scopes.length === 0) {
    return badRequest(`Grant at least one scope. Available: ${API_SCOPES.join(", ")}`);
  }

  const { record, token } = await createApiToken({
    businessId: user.businessId,
    name,
    scopes,
    createdByUserId: user.id,
    createdByName: user.name,
  });

  return NextResponse.json(
    {
      ...publicView(record),
      token,
      warning: "This is the only time the token is shown. Store it now.",
    },
    { status: 201 },
  );
}
