import "server-only";

/**
 * Reads for recurring invoice definitions (§4.3).
 *
 * A definition is a template — a client, a schedule, and the lines to bill —
 * plus the bookkeeping that says when it last ran and when it runs next. The
 * amount shown is computed from the template lines through
 * `calculateDocumentTotals`, not stored on the definition, so a price change on
 * a line is reflected the moment it is saved rather than the next time somebody
 * remembers to update a cached total.
 */

import { and, asc, eq, inArray } from "drizzle-orm";

import { db } from "@/db/client";
import { clients, recurringInvoiceLineItems, recurringInvoices } from "@/db/schema";
import { requirePermission } from "@/lib/auth/rbac";
import { calculateDocumentTotals } from "@/lib/money/totals";
import { zero, type Money } from "@/lib/money/money";

import { isUuid, todayIso, type RecurringInterval } from "./types";

export interface RecurringSummary {
  id: string;
  name: string;
  clientId: string;
  clientName: string;
  interval: RecurringInterval;
  intervalCount: number;
  nextRunDate: string;
  lastRunDate: string | null;
  endDate: string | null;
  maxOccurrences: number | null;
  occurrencesGenerated: number;
  isActive: boolean;
  autoSend: boolean;
  currency: string;
  dueInDays: number;
  /** Total of the template lines, tax included. */
  amount: Money;
  lineCount: number;
  /** True when `nextRunDate` is today or in the past. */
  isDue: boolean;
}

/** Every definition for the current business, soonest first. */
export async function listRecurringInvoices(): Promise<RecurringSummary[]> {
  const user = await requirePermission("view_document");

  const definitions = await db
    .select({
      id: recurringInvoices.id,
      name: recurringInvoices.name,
      clientId: recurringInvoices.clientId,
      clientName: clients.companyName,
      interval: recurringInvoices.interval,
      intervalCount: recurringInvoices.intervalCount,
      nextRunDate: recurringInvoices.nextRunDate,
      lastRunDate: recurringInvoices.lastRunDate,
      endDate: recurringInvoices.endDate,
      maxOccurrences: recurringInvoices.maxOccurrences,
      occurrencesGenerated: recurringInvoices.occurrencesGenerated,
      isActive: recurringInvoices.isActive,
      autoSend: recurringInvoices.autoSend,
      currency: recurringInvoices.currency,
      dueInDays: recurringInvoices.dueInDays,
    })
    .from(recurringInvoices)
    .innerJoin(clients, eq(clients.id, recurringInvoices.clientId))
    .where(eq(recurringInvoices.businessId, user.businessId))
    .orderBy(asc(recurringInvoices.nextRunDate));

  // Line items carry no business_id of their own — scoped via the parent
  // definitions already filtered above, not a second business_id filter.
  const definitionIds = definitions.map((definition) => definition.id);
  const lines = definitionIds.length
    ? await db
        .select()
        .from(recurringInvoiceLineItems)
        .where(inArray(recurringInvoiceLineItems.recurringInvoiceId, definitionIds))
        .orderBy(asc(recurringInvoiceLineItems.sortOrder))
    : [];

  const today = todayIso();

  return definitions.map((definition) => {
    const templateLines = lines.filter((line) => line.recurringInvoiceId === definition.id);

    // Empty templates are legal while a definition is being set up, and
    // `calculateDocumentTotals` handles an empty line list, so this is a plain
    // call rather than a special case.
    const totals = calculateDocumentTotals({
      currency: definition.currency,
      lines: templateLines.map((line) => ({
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        discountPercent: line.discountPercent,
        taxRatePercent: line.taxRatePercent,
      })),
    });

    return {
      ...definition,
      amount: templateLines.length === 0 ? zero(definition.currency) : totals.total,
      lineCount: templateLines.length,
      isDue: definition.isActive && definition.nextRunDate <= today,
    };
  });
}

/** One definition with its template lines, for the detail view. */
export async function getRecurringInvoice(id: string) {
  const user = await requirePermission("view_document");
  if (!isUuid(id)) return null;

  const [definition] = await db
    .select()
    .from(recurringInvoices)
    // A cross-tenant id must read exactly like a nonexistent one: filtered
    // into the query rather than fetched then checked, so there is no
    // existence to leak either way.
    .where(and(eq(recurringInvoices.id, id), eq(recurringInvoices.businessId, user.businessId)))
    .limit(1);
  if (!definition) return null;

  const lines = await db
    .select()
    .from(recurringInvoiceLineItems)
    .where(eq(recurringInvoiceLineItems.recurringInvoiceId, id))
    .orderBy(asc(recurringInvoiceLineItems.sortOrder));

  return { definition, lines };
}
