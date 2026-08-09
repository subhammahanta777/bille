import { NextResponse } from "next/server";

import { authenticateApiRequest, requireScope } from "@/lib/api/auth";
import { badRequest } from "@/lib/api/errors";
import { parsePageParams } from "@/lib/api/pagination";
import {
  API_CREATABLE_DOCUMENT_TYPES,
  DocumentCreateError,
  createDocumentApi,
  listDocumentsApi,
  parseDocumentInput,
} from "@/lib/api/resources/documents";
import { isDocumentType, type DocumentStatus } from "@/lib/documents/types";
import { DOCUMENT_STATUSES } from "@/lib/documents/types";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const auth = await authenticateApiRequest(request);
  if (!auth.ok) return auth.response;
  const denied = requireScope(auth.auth, "view_document");
  if (denied) return denied;

  const url = new URL(request.url);
  const page = parsePageParams(url.searchParams);

  const documentTypeParam = url.searchParams.get("documentType");
  const documentType = documentTypeParam && isDocumentType(documentTypeParam) ? documentTypeParam : undefined;

  const statusParam = url.searchParams.get("status");
  const status =
    statusParam && (DOCUMENT_STATUSES as readonly string[]).includes(statusParam)
      ? (statusParam as DocumentStatus)
      : undefined;

  const clientId = url.searchParams.get("clientId") || undefined;

  const result = await listDocumentsApi(auth.auth.businessId, { ...page, documentType, status, clientId });
  return NextResponse.json(result);
}

export async function POST(request: Request): Promise<Response> {
  const auth = await authenticateApiRequest(request);
  if (!auth.ok) return auth.response;
  const denied = requireScope(auth.auth, "create_document");
  if (denied) return denied;

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return badRequest("Request body must be valid JSON.");
  }

  const body = (payload && typeof payload === "object" ? payload : {}) as Record<string, unknown>;
  const issue = body.issue === true;

  if (!isDocumentType(body.documentType) || !API_CREATABLE_DOCUMENT_TYPES.includes(body.documentType)) {
    return badRequest("documentType must be one of: " + API_CREATABLE_DOCUMENT_TYPES.join(", "));
  }

  if (issue) {
    const issueDenied = requireScope(auth.auth, "send_document");
    if (issueDenied) return issueDenied;
  }

  const parsed = parseDocumentInput(body);
  if (!parsed.ok) return badRequest("Check the submitted fields.", parsed.issues);

  try {
    const created = await createDocumentApi(
      parsed.data,
      { issue, actorUserId: auth.auth.userId },
      auth.auth.businessId,
    );
    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    if (error instanceof DocumentCreateError) return badRequest(error.message);
    throw error;
  }
}
