import "server-only";

/**
 * Writing a reviewed migration plan (§8 — "Import runs in one transaction and
 * reports per-row success and failure").
 *
 * `commitMigrationPlan` must be called from inside `db.transaction(...)` — it
 * takes the open transaction, not `db`, on purpose, so an interrupted import
 * (a crashed process, a killed request) never leaves a half-written batch. The
 * plan itself is **rebuilt here**, against that same transaction, rather than
 * trusting whatever the browser last previewed: the natural-key matches and
 * the derived totals have to be current as of the moment before anything is
 * written, not as of whenever the operator loaded the preview.
 *
 * Each row still gets its own report line. A `SAVEPOINT` per row (Postgres,
 * via `tx.transaction()`) makes that possible without contradicting "one
 * transaction": one row's constraint violation rolls back only that row and
 * is reported as a failure, while everything else in the batch still commits
 * together when the outer transaction commits.
 */

import { and, eq } from "drizzle-orm";

import type { Transaction } from "@/db/client";
import { clients, documentLineItems, documents, payments, type DocumentType } from "@/db/schema";
import { record as recordAudit } from "@/lib/audit/log";
import { documentTypeLabel } from "@/lib/documents/types";
import { add, fromMajor } from "@/lib/money/money";

import { advanceSequence, continuityAnchorFor } from "./continuity";
import { maxByBucket, type ContinuityAnchor } from "./sequence";
import { buildMigrationPlan, clientInsertValues, clientUpdateValues, type MigrationInput } from "./plan";

/* -------------------------------------------------------------------------- */
/* Report                                                                     */
/* -------------------------------------------------------------------------- */

export type RowOutcome = "created" | "updated" | "unchanged" | "skipped" | "failed";

export interface ClientReportRow {
  index: number;
  lineNumber: number;
  companyName: string;
  outcome: RowOutcome;
  message: string;
}

export interface DocumentReportRow {
  index: number;
  lineNumber: number;
  number: string;
  outcome: RowOutcome;
  message: string;
}

export interface NumberingAdvance {
  documentType: DocumentType;
  periodKey: string;
  /** The number the account's own numbering will allocate next. */
  nextSequenceValue: number;
}

export interface MigrationReport {
  clients: ClientReportRow[];
  documents: DocumentReportRow[];
  numberingAdvanced: NumberingAdvance[];
  totals: {
    clients: Record<RowOutcome, number>;
    documents: Record<RowOutcome, number>;
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "That row could not be written.";
}

function emptyOutcomeCounts(): Record<RowOutcome, number> {
  return { created: 0, updated: 0, unchanged: 0, skipped: 0, failed: 0 };
}

/* -------------------------------------------------------------------------- */
/* Commit                                                                     */
/* -------------------------------------------------------------------------- */

export async function commitMigrationPlan(
  input: MigrationInput,
  tx: Transaction,
  actorUserId: string,
  businessId: string,
): Promise<MigrationReport> {
  const plan = await buildMigrationPlan(input, tx, businessId);

  /* ---------------------------------------------------------------- clients */

  const clientReport: ClientReportRow[] = [];
  const clientIdByIndex = new Map<number, string>();

  for (const row of plan.clients) {
    if (row.action === "error") {
      clientReport.push({
        index: row.index,
        lineNumber: row.lineNumber,
        companyName: row.companyName,
        outcome: "failed",
        message: row.errors.join(" "),
      });
      continue;
    }

    if (row.action === "skip") {
      clientReport.push({
        index: row.index,
        lineNumber: row.lineNumber,
        companyName: row.companyName,
        outcome: "skipped",
        message: row.warnings[0] ?? "Duplicate within this file.",
      });
      continue;
    }

    if (row.action === "unchanged") {
      clientIdByIndex.set(row.index - 1, row.existingId!);
      clientReport.push({
        index: row.index,
        lineNumber: row.lineNumber,
        companyName: row.companyName,
        outcome: "unchanged",
        message: "Already on file with the same details.",
      });
      continue;
    }

    try {
      if (row.action === "update") {
        const existingId = row.existingId!;
        await tx.transaction(async (sp) => {
          await sp
            .update(clients)
            .set(clientUpdateValues(row.values!))
            .where(and(eq(clients.id, existingId), eq(clients.businessId, businessId)));
        });
        clientIdByIndex.set(row.index - 1, existingId);
        await recordAudit(
          {
            entityType: "clients",
            entityId: existingId,
            action: "updated",
            summary: `Updated from migration import (${row.changes.join(", ")}).`,
          },
          tx,
        );
        clientReport.push({
          index: row.index,
          lineNumber: row.lineNumber,
          companyName: row.companyName,
          outcome: "updated",
          message: `Updated ${row.changes.join(", ")}.`,
        });
      } else {
        const values = clientInsertValues(row.values!, input.options.defaultCurrency, businessId);
        const id = await tx.transaction(async (sp) => {
          const [created] = await sp.insert(clients).values(values).returning({ id: clients.id });
          if (!created) throw new Error("The client row was not created.");
          return created.id;
        });
        clientIdByIndex.set(row.index - 1, id);
        await recordAudit(
          { entityType: "clients", entityId: id, action: "created", summary: "Created from migration import." },
          tx,
        );
        clientReport.push({
          index: row.index,
          lineNumber: row.lineNumber,
          companyName: row.companyName,
          outcome: "created",
          message: "Added to the client directory.",
        });
      }
    } catch (error) {
      clientReport.push({
        index: row.index,
        lineNumber: row.lineNumber,
        companyName: row.companyName,
        outcome: "failed",
        message: errorMessage(error),
      });
    }
  }

  /* -------------------------------------------------------------- documents */

  const documentReport: DocumentReportRow[] = [];
  const anchors: ContinuityAnchor[] = [];

  for (const row of plan.documents) {
    if (row.action === "error") {
      documentReport.push({
        index: row.index,
        lineNumber: row.lineNumber,
        number: row.number,
        outcome: "failed",
        message: row.errors.join(" "),
      });
      continue;
    }

    if (row.action === "skip") {
      documentReport.push({
        index: row.index,
        lineNumber: row.lineNumber,
        number: row.number,
        outcome: "skipped",
        message: row.warnings[0] ?? "Already on file.",
      });
      continue;
    }

    const parsed = row.parsed!;
    const derivedTotals = row.derivedTotals!;
    const statusPlan = row.statusPlan!;

    const clientId =
      row.clientRef.kind === "existing"
        ? row.clientRef.id
        : row.clientRef.kind === "planned"
          ? clientIdByIndex.get(row.clientRef.clientIndex)
          : undefined;

    if (!clientId) {
      documentReport.push({
        index: row.index,
        lineNumber: row.lineNumber,
        number: row.number,
        outcome: "failed",
        message: "The client for this row could not be resolved — see the client rows above.",
      });
      continue;
    }

    try {
      const anchor = await continuityAnchorFor(
        parsed.documentType,
        parsed.number,
        parsed.issueDate,
        tx,
        businessId,
      );

      await tx.transaction(async (sp) => {
        const totals = derivedTotals.totals;
        const line = totals.lines[0]!;

        const [created] = await sp
          .insert(documents)
          .values({
            businessId,
            documentType: parsed.documentType,
            clientId,
            status: statusPlan.status,
            number: parsed.number,
            sequenceValue: anchor?.sequenceValue ?? null,
            sequencePeriodKey: anchor?.periodKey ?? null,
            issueDate: parsed.issueDate,
            deliveryDate: parsed.deliveryDate ?? null,
            dueDate: parsed.dueDate ?? null,
            currency: parsed.currency,
            subtotalAmount: totals.subtotal.amount,
            discountTotalAmount: totals.discountTotal.amount,
            netTotalAmount: totals.netTotal.amount,
            taxTotalAmount: totals.taxTotal.amount,
            totalAmount: totals.total.amount,
            depositAmount: 0,
            taxBreakdown: totals.taxBreakdown.map((r) => ({
              ratePercent: r.ratePercent,
              netAmount: r.net.amount,
              taxAmount: r.tax.amount,
            })),
            notes: parsed.notes ?? null,
            reference: parsed.reference ?? null,
            createdByUserId: actorUserId,
            sentAt: new Date(`${parsed.issueDate}T12:00:00Z`),
            paidAt: statusPlan.status === "paid" ? new Date(`${statusPlan.paidDate}T12:00:00Z`) : null,
            cancelledAt: statusPlan.status === "cancelled" ? new Date(`${parsed.issueDate}T12:00:00Z`) : null,
          })
          .returning({ id: documents.id });
        if (!created) throw new Error("The document row was not created.");

        await sp.insert(documentLineItems).values({
          documentId: created.id,
          description: parsed.description,
          quantity: String(derivedTotals.line.quantity),
          unit: null,
          unitPrice: String(derivedTotals.line.unitPrice),
          discountPercent: String(derivedTotals.line.discountPercent ?? "0"),
          taxRatePercent: String(derivedTotals.line.taxRatePercent),
          currency: parsed.currency,
          lineSubtotalAmount: line.gross.amount,
          lineDiscountAmount: line.discount.amount,
          lineNetAmount: line.net.amount,
          lineTaxAmount: line.tax.amount,
          lineTotalAmount: add(line.net, line.tax).amount,
          sortOrder: 0,
        });

        if (statusPlan.paymentAmount) {
          const amount = fromMajor(statusPlan.paymentAmount, parsed.currency);
          await sp.insert(payments).values({
            businessId,
            documentId: created.id,
            amount: amount.amount,
            currency: parsed.currency,
            paidAt: new Date(`${statusPlan.paidDate}T12:00:00Z`),
            method: parsed.paymentMethod,
            notes: "Recorded from migration import.",
            recordedByUserId: actorUserId,
          });
        }

        await recordAudit(
          {
            entityType: "documents",
            entityId: created.id,
            action: "created",
            summary: `${documentTypeLabel(parsed.documentType)} ${parsed.number} imported from migration.`,
          },
          sp,
        );
      });

      if (anchor) anchors.push(anchor);

      documentReport.push({
        index: row.index,
        lineNumber: row.lineNumber,
        number: row.number,
        outcome: "created",
        message: `Imported as ${row.status}, total ${row.total}.`,
      });
    } catch (error) {
      documentReport.push({
        index: row.index,
        lineNumber: row.lineNumber,
        number: row.number,
        outcome: "failed",
        message: errorMessage(error),
      });
    }
  }

  /* --------------------------------------------------------- numbering continuity */

  const numberingAdvanced: NumberingAdvance[] = [];
  for (const bucket of maxByBucket(anchors).values()) {
    await advanceSequence(bucket.documentType, bucket.periodKey, bucket.sequenceValue, tx, businessId);
    numberingAdvanced.push({
      documentType: bucket.documentType,
      periodKey: bucket.periodKey,
      nextSequenceValue: bucket.sequenceValue + 1,
    });
  }

  return {
    clients: clientReport,
    documents: documentReport,
    numberingAdvanced,
    totals: {
      clients: tally(clientReport),
      documents: tally(documentReport),
    },
  };
}

function tally(rows: readonly { outcome: RowOutcome }[]): Record<RowOutcome, number> {
  const counts = emptyOutcomeCounts();
  for (const row of rows) counts[row.outcome] += 1;
  return counts;
}
