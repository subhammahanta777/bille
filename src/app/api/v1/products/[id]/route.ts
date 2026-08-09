import { NextResponse } from "next/server";

import { authenticateApiRequest, requireScope } from "@/lib/api/auth";
import { badRequest, notFound } from "@/lib/api/errors";
import { archiveProductApi, getProductApi, parseProductInput, updateProductApi } from "@/lib/api/resources/products";
import { isUuid } from "@/lib/documents/types";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: RouteContext<"/api/v1/products/[id]">,
): Promise<Response> {
  const auth = await authenticateApiRequest(request);
  if (!auth.ok) return auth.response;
  const denied = requireScope(auth.auth, "manage_products");
  if (denied) return denied;

  const { id } = await context.params;
  if (!isUuid(id)) return notFound("That product could not be found.");

  const product = await getProductApi(id, auth.auth.businessId);
  if (!product) return notFound("That product could not be found.");
  return NextResponse.json(product);
}

export async function PATCH(
  request: Request,
  context: RouteContext<"/api/v1/products/[id]">,
): Promise<Response> {
  const auth = await authenticateApiRequest(request);
  if (!auth.ok) return auth.response;
  const denied = requireScope(auth.auth, "manage_products");
  if (denied) return denied;

  const { id } = await context.params;
  if (!isUuid(id)) return notFound("That product could not be found.");

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return badRequest("Request body must be valid JSON.");
  }

  const parsed = parseProductInput(payload);
  if (!parsed.ok) return badRequest("Check the submitted fields.", parsed.issues);

  const updated = await updateProductApi(id, parsed.data, { userId: auth.auth.userId }, auth.auth.businessId);
  if (!updated) return notFound("That product could not be found.");
  return NextResponse.json(updated);
}

export async function DELETE(
  request: Request,
  context: RouteContext<"/api/v1/products/[id]">,
): Promise<Response> {
  const auth = await authenticateApiRequest(request);
  if (!auth.ok) return auth.response;
  const denied = requireScope(auth.auth, "manage_products");
  if (denied) return denied;

  const { id } = await context.params;
  if (!isUuid(id)) return notFound("That product could not be found.");

  const ok = await archiveProductApi(id, { userId: auth.auth.userId }, auth.auth.businessId);
  if (!ok) return notFound("That product could not be found.");
  return new Response(null, { status: 204 });
}
