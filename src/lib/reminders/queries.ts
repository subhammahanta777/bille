import "server-only";

/**
 * The RBAC-gated read for the per-document reminder history view. `log.ts`'s
 * `listReminderHistory` itself carries no guard — the scheduled evaluator has
 * no session to check — so this is the thin, permission-checked wrapper every
 * UI surface should call instead.
 */

import { requirePermission } from "@/lib/auth/rbac";
import { isUuid } from "@/lib/documents/types";

import { listReminderHistory, type ReminderHistoryEntry } from "./log";

export type { ReminderHistoryEntry };

export async function getReminderHistory(documentId: string): Promise<ReminderHistoryEntry[]> {
  const user = await requirePermission("view_document");
  if (!isUuid(documentId)) return [];
  return listReminderHistory(user.businessId, documentId);
}
