/**
 * `GET/POST /api/v1/clients` — the client directory, over the public API.
 *
 * Reading the directory requires the `manage_clients` scope, not a separate
 * read-only one: the RBAC matrix this API's scopes are mapped onto has no
 * narrower "view clients" permission (see `src/lib/api/scopes.ts`), and an
 * external system with no reason to see client data has no reason to hold this
 * scope either.
 */

import { NextResponse } from "next/server";

import { authenticateApiRequest, requireScope } from "@/lib/api/auth";
import { badRequest } from "@/lib/api/errors";
import { parsePageParams } from "@/lib/api/pagination";
import { createClientApi, listClientsApi, parseClientInput } from "@/lib/api/resources/clients";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const auth = await authenticateApiRequest(request);
  if (!auth.ok) return auth.response;
  const denied = requireScope(auth.auth, "manage_clients");
  if (denied) return denied;

  const url = new URL(request.url);
  const page = parsePageParams(url.searchParams);
  const search = url.searchParams.get("search")?.trim() || undefined;
  const archivedParam = url.searchParams.get("archived");
  const archived = archivedParam === null ? undefined : archivedParam === "true";

  const result = await listClientsApi(auth.auth.businessId, { ...page, search, archived });
  return NextResponse.json(result);
}

export async function POST(request: Request): Promise<Response> {
  const auth = await authenticateApiRequest(request);
  if (!auth.ok) return auth.response;
  const denied = requireScope(auth.auth, "manage_clients");
  if (denied) return denied;

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return badRequest("Request body must be valid JSON.");
  }

  const parsed = parseClientInput(payload);
  if (!parsed.ok) return badRequest("Check the submitted fields.", parsed.issues);

  const created = await createClientApi(parsed.data, { userId: auth.auth.userId }, auth.auth.businessId);
  return NextResponse.json(created, { status: 201 });
}
