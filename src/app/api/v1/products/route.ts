import { NextResponse } from "next/server";

import { authenticateApiRequest, requireScope } from "@/lib/api/auth";
import { badRequest } from "@/lib/api/errors";
import { parsePageParams } from "@/lib/api/pagination";
import { createProductApi, listProductsApi, parseProductInput } from "@/lib/api/resources/products";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const auth = await authenticateApiRequest(request);
  if (!auth.ok) return auth.response;
  const denied = requireScope(auth.auth, "manage_products");
  if (denied) return denied;

  const url = new URL(request.url);
  const page = parsePageParams(url.searchParams);
  const search = url.searchParams.get("search")?.trim() || undefined;
  const activeParam = url.searchParams.get("active");
  const active = activeParam === null ? undefined : activeParam === "true";

  const result = await listProductsApi(auth.auth.businessId, { ...page, search, active });
  return NextResponse.json(result);
}

export async function POST(request: Request): Promise<Response> {
  const auth = await authenticateApiRequest(request);
  if (!auth.ok) return auth.response;
  const denied = requireScope(auth.auth, "manage_products");
  if (denied) return denied;

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return badRequest("Request body must be valid JSON.");
  }

  const parsed = parseProductInput(payload);
  if (!parsed.ok) return badRequest("Check the submitted fields.", parsed.issues);

  const created = await createProductApi(parsed.data, { userId: auth.auth.userId }, auth.auth.businessId);
  return NextResponse.json(created, { status: 201 });
}
