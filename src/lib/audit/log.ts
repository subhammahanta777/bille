import "server-only";

/**
 * The audit trail (§6 — "an audit trail of document changes and status
 * transitions").
 *
 * The `audit_log` table has been in the schema since the first migration; this
 * is the module that finally writes to it. Three rules shape the design:
 *
 *  1. **Auditing never fails the operation it is auditing.** `record()` catches
 *     everything and logs to the console instead of throwing. An invoice that
 *     was genuinely sent must not be reported as failed because a log insert
 *     hit a constraint. The trail is evidence, not a transaction participant.
 *  2. **The actor is resolved here, not passed in.** Callers hand over what
 *     changed; who changed it comes from the session, so a caller cannot
 *     accidentally (or deliberately) attribute a change to somebody else.
 *  3. **Only changed columns are stored.** `before`/`after` hold a diff, not two
 *     copies of the row — the schema comment asks for exactly that, and a full
 *     row snapshot would quietly copy every client's contact details into a
 *     second table.
 *
 * Reading the trail is gated on `view_financials`, the same permission that
 * governs the reporting surfaces it describes.
 */

import { desc, eq, sql, type SQL } from "drizzle-orm";
import { headers } from "next/headers";

import { db, type Database, type Transaction } from "@/db/client";
import { auditLog, users, type AuditAction } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth/session";
import { requirePermission } from "@/lib/auth/rbac";

type Db = Database | Transaction;

/** A plain JSON-serialisable value, which is all a diff ever holds. */
type Scalar = string | number | boolean | null;

export interface AuditEntryInput {
  /** Owning tenant. Required for request-less jobs; otherwise derived from the actor. */
  businessId?: string;
  /** Table name: "documents", "clients", "users", "settings", … */
  entityType: string;
  /** Primary key as text — `settings` is keyed by an integer, everything else by uuid. */
  entityId?: string | null;
  action: AuditAction;
  /** One line, written for a person reading an activity feed. */
  summary?: string;
  before?: Record<string, Scalar> | null;
  after?: Record<string, Scalar> | null;
  /**
   * Overrides the session lookup. Only for callers that genuinely have no
   * request scope — a BullMQ worker generating a recurring invoice, or the
   * login action, which knows the user before the cookie exists.
   */
  userId?: string | null;
}

/** Best-effort request provenance. Absent outside a request (worker, CLI). */
async function origin(): Promise<{ ipAddress: string | null; userAgent: string | null }> {
  try {
    const h = await headers();
    return {
      ipAddress: h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip") ?? null,
      userAgent: h.get("user-agent"),
    };
  } catch {
    return { ipAddress: null, userAgent: null };
  }
}

/**
 * Append one entry. Never throws.
 *
 * Pass `conn` when the change is inside a transaction *and* you want the trail
 * to roll back with it. Leave it out — the common case — and the entry survives
 * a later rollback, which is usually what an auditor wants from an attempt.
 */
export async function record(entry: AuditEntryInput, conn: Db = db): Promise<void> {
  try {
    // An explicit userId (including null for a worker) is authoritative and
    // must not touch request-only cookies merely to be ignored afterwards.
    const currentUser = entry.userId === undefined ? await getCurrentUser() : null;
    const actorId = entry.userId !== undefined ? entry.userId : (currentUser?.id ?? null);
    const businessId = entry.businessId ?? currentUser?.businessId ?? (actorId
      ? await conn.select({ businessId: users.businessId }).from(users).where(eq(users.id, actorId)).limit(1).then((rows) => rows[0]?.businessId)
      : undefined);
    if (!businessId) {
      console.error("Audit entry has no business context", { entry });
      return;
    }
    const { ipAddress, userAgent } = await origin();

    await conn.insert(auditLog).values({
      businessId,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      userId: actorId,
      action: entry.action,
      before: entry.before ?? null,
      after: entry.after ?? null,
      summary: entry.summary ?? null,
      ipAddress,
      userAgent,
    });
  } catch (error) {
    // Deliberately swallowed — see rule 1 in the module comment.
    console.error("Audit entry could not be written", { entry, error });
  }
}

/**
 * The changed subset of two versions of a row, as `{ before, after }`.
 *
 * Keys present in `next` are compared against `previous`; keys only in
 * `previous` are ignored, because a form that does not submit a column has not
 * changed it. Returns `null` when nothing moved, so a no-op save writes no
 * entry at all.
 */
export function diff<T extends Record<string, unknown>>(
  previous: T,
  next: Partial<T>,
): { before: Record<string, Scalar>; after: Record<string, Scalar> } | null {
  const before: Record<string, Scalar> = {};
  const after: Record<string, Scalar> = {};
  let changed = false;

  for (const [key, value] of Object.entries(next)) {
    const wasValue = previous[key];
    if (Object.is(normalise(wasValue), normalise(value))) continue;
    before[key] = normalise(wasValue);
    after[key] = normalise(value);
    changed = true;
  }

  return changed ? { before, after } : null;
}

/** Anything that is not a JSON scalar is stored as its string form. */
function normalise(value: unknown): Scalar {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (value instanceof Date) return value.toISOString();
  return JSON.stringify(value);
}

/* -------------------------------------------------------------------------- */
/* Reading the trail                                                          */
/* -------------------------------------------------------------------------- */

export interface AuditEntryView {
  id: string;
  entityType: string;
  entityId: string | null;
  action: AuditAction;
  summary: string | null;
  createdAt: Date;
  userName: string | null;
  userEmail: string | null;
}

export interface AuditQuery {
  entityType?: string;
  entityId?: string;
  limit?: number;
}

/** Recent entries, newest first. Guarded — an audit trail is financial data. */
export async function listAuditEntries(query: AuditQuery = {}): Promise<AuditEntryView[]> {
  await requirePermission("view_financials");

  const conditions: SQL[] = [];
  if (query.entityType) conditions.push(eq(auditLog.entityType, query.entityType));
  if (query.entityId) conditions.push(eq(auditLog.entityId, query.entityId));

  return db
    .select({
      id: auditLog.id,
      entityType: auditLog.entityType,
      entityId: auditLog.entityId,
      action: auditLog.action,
      summary: auditLog.summary,
      createdAt: auditLog.createdAt,
      userName: users.name,
      userEmail: users.email,
    })
    .from(auditLog)
    .leftJoin(users, eq(users.id, auditLog.userId))
    .where(conditions.length > 0 ? sql.join(conditions, sql` and `) : undefined)
    .orderBy(desc(auditLog.createdAt))
    .limit(Math.min(Math.max(query.limit ?? 50, 1), 200));
}

/** Human-readable action names for the activity feed. */
export const AUDIT_ACTION_LABELS: Record<AuditAction, string> = {
  created: "Created",
  updated: "Updated",
  deleted: "Deleted",
  status_changed: "Status changed",
  sent: "Sent",
  viewed: "Viewed",
  payment_recorded: "Payment recorded",
  payment_deleted: "Payment removed",
  converted: "Converted",
  login: "Signed in",
  logout: "Signed out",
};
