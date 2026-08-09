/**
 * `GET /api/v1/integrations/xero/status` — owner session. Reports whether Xero
 * has credentials saved and a connection completed, never any secret value.
 */

import { NextResponse } from "next/server";

import { requireOwner } from "@/lib/auth";
import { isAuthorizationError } from "@/lib/auth/rbac";
import { forbidden } from "@/lib/api/errors";
import { getXeroConnectionState } from "@/lib/integrations/xero/client";
import { listSyncRecords } from "@/lib/integrations/xero/sync-store";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  let user;
  try {
    user = await requireOwner();
  } catch (error) {
    if (isAuthorizationError(error)) return forbidden(error.message);
    throw error;
  }

  const state = await getXeroConnectionState(user.businessId);
  const records = await listSyncRecords(user.businessId);
  const synced = Object.values(records).filter((r) => r.status === "synced").length;
  const failed = Object.values(records).filter((r) => r.status === "error").length;

  return NextResponse.json({ ...state, syncedCount: synced, failedCount: failed });
}
