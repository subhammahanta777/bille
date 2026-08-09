import { NextResponse } from "next/server";

import { authenticateApiRequest, requireScope } from "@/lib/api/auth";
import { badRequest, notFound } from "@/lib/api/errors";
import { archiveClientApi, getClientApi, parseClientInput, updateClientApi } from "@/lib/api/resources/clients";
import { isUuid } from "@/lib/documents/types";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: RouteContext<"/api/v1/clients/[id]">,
): Promise<Response> {
  const auth = await authenticateApiRequest(request);
  if (!auth.ok) return auth.response;
  const denied = requireScope(auth.auth, "manage_clients");
  if (denied) return denied;

  const { id } = await context.params;
  if (!isUuid(id)) return notFound("That client could not be found.");

  const client = await getClientApi(id, auth.auth.businessId);
  if (!client) return notFound("That client could not be found.");
  return NextResponse.json(client);
}

export async function PATCH(
  request: Request,
  context: RouteContext<"/api/v1/clients/[id]">,
): Promise<Response> {
  const auth = await authenticateApiRequest(request);
  if (!auth.ok) return auth.response;
  const denied = requireScope(auth.auth, "manage_clients");
  if (denied) return denied;

  const { id } = await context.params;
  if (!isUuid(id)) return notFound("That client could not be found.");

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return badRequest("Request body must be valid JSON.");
  }

  const parsed = parseClientInput(payload);
  if (!parsed.ok) return badRequest("Check the submitted fields.", parsed.issues);

  const updated = await updateClientApi(id, parsed.data, { userId: auth.auth.userId }, auth.auth.businessId);
  if (!updated) return notFound("That client could not be found.");
  return NextResponse.json(updated);
}

export async function DELETE(
  request: Request,
  context: RouteContext<"/api/v1/clients/[id]">,
): Promise<Response> {
  const auth = await authenticateApiRequest(request);
  if (!auth.ok) return auth.response;
  const denied = requireScope(auth.auth, "manage_clients");
  if (denied) return denied;

  const { id } = await context.params;
  if (!isUuid(id)) return notFound("That client could not be found.");

  const result = await archiveClientApi(id, { userId: auth.auth.userId }, auth.auth.businessId);
  if (!result.ok) return notFound(result.message);
  return new Response(null, { status: 204 });
}
