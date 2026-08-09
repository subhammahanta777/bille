import { NextResponse } from "next/server";

import { authenticateApiRequest, requireScope } from "@/lib/api/auth";
import { badRequest } from "@/lib/api/errors";
import {
  PaymentRecordError,
  listPaymentsApi,
  parsePaymentInput,
  recordPaymentApi,
} from "@/lib/api/resources/payments";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: RouteContext<"/api/v1/documents/[id]/payments">,
): Promise<Response> {
  const auth = await authenticateApiRequest(request);
  if (!auth.ok) return auth.response;
  const denied = requireScope(auth.auth, "manage_payments");
  if (denied) return denied;

  const { id } = await context.params;
  const payments = await listPaymentsApi(id, auth.auth.businessId);
  return NextResponse.json({ data: payments });
}

export async function POST(
  request: Request,
  context: RouteContext<"/api/v1/documents/[id]/payments">,
): Promise<Response> {
  const auth = await authenticateApiRequest(request);
  if (!auth.ok) return auth.response;
  const denied = requireScope(auth.auth, "manage_payments");
  if (denied) return denied;

  const { id } = await context.params;

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return badRequest("Request body must be valid JSON.");
  }

  const body = { ...(payload && typeof payload === "object" ? payload : {}), documentId: id };
  const parsed = parsePaymentInput(body);
  if (!parsed.ok) return badRequest("Check the submitted fields.", parsed.issues);

  try {
    const payment = await recordPaymentApi(parsed.data, { userId: auth.auth.userId }, auth.auth.businessId);
    return NextResponse.json(payment, { status: 201 });
  } catch (error) {
    if (error instanceof PaymentRecordError) return badRequest(error.message);
    throw error;
  }
}
