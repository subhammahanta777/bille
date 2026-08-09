import { NextResponse } from "next/server";

import { authenticateApiRequest, requireScope } from "@/lib/api/auth";
import { notFound } from "@/lib/api/errors";
import { getDocumentApi } from "@/lib/api/resources/documents";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: RouteContext<"/api/v1/documents/[id]">,
): Promise<Response> {
  const auth = await authenticateApiRequest(request);
  if (!auth.ok) return auth.response;
  const denied = requireScope(auth.auth, "view_document");
  if (denied) return denied;

  const { id } = await context.params;
  const document = await getDocumentApi(id, auth.auth.businessId);
  if (!document) return notFound("That document could not be found.");
  return NextResponse.json(document);
}
