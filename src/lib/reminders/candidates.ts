import "server-only";

/**
 * The read behind the daily evaluator: every invoice a reminder could apply
 * to. No RBAC guard — this runs from the BullMQ worker, which has no session
 * to check; the manual "send now" action (which does have a session) checks
 * `send_document` itself before calling in here.
 *
 * Draft, paid and cancelled invoices are excluded by construction — they
 * simply never carry `status` "unpaid"/"overdue" (`documents/actions.ts`'s
 * `issuedStatus`/payment derivation is the single place that status is set).
 * Credit notes are billable too but are never "due" from the client, so this
 * is scoped to `documentType = "invoice"` explicitly rather than reusing
 * `DOCUMENT_TYPE_META[...].billable`.
 */

import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";

import { db } from "@/db/client";
import { clients, documents } from "@/db/schema";
import { money, subtract, type Money } from "@/lib/money/money";

export interface ReminderCandidate {
  id: string;
  number: string | null;
  currency: string;
  /** Due date, "YYYY-MM-DD" — guaranteed non-null by the query below. */
  dueDate: string;
  amountDue: Money;
  clientName: string;
  clientContact: string | null;
  /** Guaranteed non-null by the query below. */
  clientEmail: string;
}

/**
 * Correlated subquery for the sum paid so far. Hand-aliased raw SQL, not a
 * join — see the identical trap documented in `src/lib/documents/queries.ts`:
 * a `sql` template's `${payments.documentId}` renders unqualified, so inside
 * a subquery it silently resolves against the *inner* table on both sides.
 */
const paidAmountSql = sql<number>`(
  select coalesce(sum(pay.amount), 0)::bigint
  from payments pay
  where pay.document_id = documents.id
)`;

export async function listReminderCandidates(businessId: string): Promise<ReminderCandidate[]> {
  const rows = await db
    .select({
      id: documents.id,
      number: documents.number,
      currency: documents.currency,
      totalAmount: documents.totalAmount,
      paidAmount: paidAmountSql,
      dueDate: documents.dueDate,
      clientName: clients.companyName,
      clientContact: clients.contactPerson,
      clientEmail: clients.email,
    })
    .from(documents)
    .innerJoin(clients, eq(clients.id, documents.clientId))
    .where(
      and(
        eq(documents.businessId, businessId),
        eq(documents.documentType, "invoice"),
        inArray(documents.status, ["unpaid", "overdue"]),
        isNotNull(documents.dueDate),
        isNotNull(clients.email),
      ),
    );

  return rows
    .filter((row): row is typeof row & { dueDate: string; clientEmail: string } =>
      Boolean(row.dueDate && row.clientEmail),
    )
    .map((row) => {
      const total = money(row.totalAmount, row.currency);
      const paid = money(Number(row.paidAmount), row.currency);
      return {
        id: row.id,
        number: row.number,
        currency: row.currency,
        dueDate: row.dueDate,
        amountDue: subtract(total, paid),
        clientName: row.clientName,
        clientContact: row.clientContact,
        clientEmail: row.clientEmail,
      };
    })
    .filter((row) => row.amountDue.amount > 0);
}
