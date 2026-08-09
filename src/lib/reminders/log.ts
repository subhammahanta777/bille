import "server-only";

/**
 * The "database record of what was sent" the task brief asks for.
 *
 * No new table — `audit_log` (already in the schema, already written through
 * by `@/lib/audit/log`) is exactly a append-only record of "this happened to
 * this document", which is what a sent reminder is. Each row's `after` JSON
 * carries `{ offsetDays, manual }`: `offsetDays` identifies which rule fired
 * (matching `ReminderRule.offsetDays`), `manual: true` marks a "send now"
 * click, which is not tied to a rule and is therefore exempt from the
 * once-per-rule dedup check below.
 *
 * `entityType` is `"document_reminders"` rather than `"documents"` so this
 * table doubles as its own index — a plain `entityType`+`entityId` lookup
 * (the existing `audit_log_entity_idx`) finds only reminder sends, not every
 * audit row a document ever accumulated.
 */

import { and, desc, eq, sql } from "drizzle-orm";

import { db, type Database, type Transaction } from "@/db/client";
import { auditLog, documents, users, type ReminderRule } from "@/db/schema";
import { record as recordAudit } from "@/lib/audit/log";

export const REMINDER_ENTITY_TYPE = "document_reminders";

type Db = Database | Transaction;

/** Has this exact rule (by offset) already fired for this document? */
export async function reminderAlreadySent(
  businessId: string,
  documentId: string,
  offsetDays: number,
  conn: Db = db,
): Promise<boolean> {
  const [row] = await conn
    .select({ id: auditLog.id })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.businessId, businessId),
        eq(auditLog.entityType, REMINDER_ENTITY_TYPE),
        eq(auditLog.entityId, documentId),
        eq(auditLog.action, "sent"),
        sql`(${auditLog.after} ->> 'offsetDays')::int = ${offsetDays}`,
      ),
    )
    .limit(1);
  return row !== undefined;
}

export interface RecordReminderSentInput {
  businessId: string;
  documentId: string;
  /** The rule that fired, or `null` for a manual "send now". */
  rule: ReminderRule | null;
  summary: string;
  /** `null` for a system (scheduled job) send — see `@/lib/audit/log`'s `userId`. */
  actorId: string | null;
}

export async function recordReminderSent(input: RecordReminderSentInput, conn: Db = db): Promise<void> {
  await recordAudit(
    {
      businessId: input.businessId,
      entityType: REMINDER_ENTITY_TYPE,
      entityId: input.documentId,
      action: "sent",
      summary: input.summary,
      after: { offsetDays: input.rule?.offsetDays ?? null, manual: input.rule === null },
      userId: input.actorId,
    },
    conn,
  );

  // `documents.last_reminder_sent_at` — already in the schema for exactly
  // this ("to avoid double-nagging"). The audit row above is the actual
  // per-rule dedup record; this is the cheap, at-a-glance signal for the
  // document detail and list views.
  await conn.update(documents).set({ lastReminderSentAt: new Date() }).where(eq(documents.id, input.documentId));
}

export interface ReminderHistoryEntry {
  id: string;
  /** `null` for a manual send. */
  offsetDays: number | null;
  manual: boolean;
  summary: string | null;
  sentAt: Date;
  /** `null` when the scheduled job sent it, not a person. */
  sentBy: string | null;
}

/** Every reminder recorded for one document, newest first. No RBAC guard —
 * callers (the settings/document actions) check `view_document` themselves. */
export async function listReminderHistory(businessId: string, documentId: string): Promise<ReminderHistoryEntry[]> {
  const rows = await db
    .select({
      id: auditLog.id,
      after: auditLog.after,
      summary: auditLog.summary,
      createdAt: auditLog.createdAt,
      userName: users.name,
    })
    .from(auditLog)
    .leftJoin(users, eq(users.id, auditLog.userId))
    .where(and(eq(auditLog.businessId, businessId), eq(auditLog.entityType, REMINDER_ENTITY_TYPE), eq(auditLog.entityId, documentId)))
    .orderBy(desc(auditLog.createdAt));

  return rows.map((row) => {
    const after = (row.after ?? {}) as { offsetDays?: number | null; manual?: boolean };
    return {
      id: row.id,
      offsetDays: after.offsetDays ?? null,
      manual: Boolean(after.manual),
      summary: row.summary,
      sentAt: row.createdAt,
      sentBy: row.userName,
    };
  });
}
