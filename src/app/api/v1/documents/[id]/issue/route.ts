import { NextResponse } from "next/server";

import { authenticateApiRequest, requireScope } from "@/lib/api/auth";
import { conflict, notFound } from "@/lib/api/errors";
import { DocumentIssueError, issueDocumentApi } from "@/lib/api/resources/documents";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: RouteContext<"/api/v1/documents/[id]/issue">,
): Promise<Response> {
  const auth = await authenticateApiRequest(request);
  if (!auth.ok) return auth.response;
  const denied = requireScope(auth.auth, "send_document");
  if (denied) return denied;

  const { id } = await context.params;

  try {
    const document = await issueDocumentApi(id, { userId: auth.auth.userId }, auth.auth.businessId);
    return NextResponse.json(document);
  } catch (error) {
    if (error instanceof DocumentIssueError) {
      if (error.message === "Unknown document.") return notFound(error.message);
      return conflict(error.message);
    }
    throw error;
  }
}
