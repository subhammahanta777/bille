import "server-only";

/**
 * Invoice-numbering continuity (§8 — "Invoice numbering continuity should be
 * preserved so the new system continues the existing sequence without gaps
 * or duplicates").
 *
 * A migrated document keeps the number its export gave it, verbatim — it is a
 * record a client has already seen, and rewriting it would defeat the point
 * of preserving history. What this module does is make sure the *next*
 * number the app allocates (`@/lib/documents/numbering`, unmodified and
 * reused rather than reimplemented here) picks up after the highest one just
 * imported, instead of colliding with it.
 */

import { sql } from "drizzle-orm";

import type { Database, Transaction } from "@/db/client";
import { numberingSequences, type DocumentType } from "@/db/schema";
import { periodKeyFor, schemeFor } from "@/lib/documents/numbering";

import { extractSequenceValue, type ContinuityAnchor } from "./sequence";

type Db = Database | Transaction;

/** Which (period bucket, minimum sequence value) an imported document implies. */
export async function continuityAnchorFor(
  documentType: DocumentType,
  number: string,
  issueDateIso: string,
  conn: Db,
  businessId: string,
): Promise<ContinuityAnchor | null> {
  const sequenceValue = extractSequenceValue(number);
  if (sequenceValue === null) return null;

  const scheme = await schemeFor(documentType, businessId, conn);
  const periodKey = periodKeyFor(scheme, new Date(`${issueDateIso}T00:00:00Z`));
  return { documentType, periodKey, sequenceValue };
}

/**
 * Bumps a sequence bucket up to at least `atLeast`, never down.
 *
 * Idempotent: running the same import twice, or in a different row order,
 * converges on the same maximum either way (`GREATEST`, not `+`), which is
 * exactly what lets a re-import leave numbering alone.
 */
export async function advanceSequence(
  documentType: DocumentType,
  periodKey: string,
  atLeast: number,
  conn: Db,
  businessId: string,
): Promise<void> {
  if (atLeast <= 0) return;
  await conn
    .insert(numberingSequences)
    .values({ businessId, documentType, periodKey, lastValue: atLeast })
    .onConflictDoUpdate({
      target: [numberingSequences.businessId, numberingSequences.documentType, numberingSequences.periodKey],
      set: {
        lastValue: sql`greatest(${numberingSequences.lastValue}, ${atLeast})`,
        updatedAt: new Date(),
      },
    });
}
