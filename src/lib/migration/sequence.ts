/**
 * The pure half of invoice-numbering continuity (§8) — split out from
 * `./continuity.ts` (which touches the database) purely so this part can be
 * unit-tested without a Postgres connection, the same split `./csv.ts` /
 * `./fields.ts` / `./parse.ts` already draw against `./plan.ts`.
 */

import type { DocumentType } from "@/db/schema";

/**
 * The trailing run of digits in a document number — "INV-2024-0032" → 32,
 * "BILLDU118" → 118 — used as the continuity anchor. This is also what the
 * app's own `{seq}` numbering placeholder renders, so it lines up with a
 * historical export that happens to already follow the same convention, and
 * degrades gracefully (no anchor) for one that does not.
 */
export function extractSequenceValue(number: string): number | null {
  const match = /(\d+)(?!.*\d)/.exec(number);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

export interface ContinuityAnchor {
  documentType: DocumentType;
  periodKey: string;
  sequenceValue: number;
}

/** Folds a list of anchors down to the highest sequence value per bucket. */
export function maxByBucket(
  anchors: readonly ContinuityAnchor[],
): Map<string, ContinuityAnchor> {
  const byBucket = new Map<string, ContinuityAnchor>();
  for (const anchor of anchors) {
    const key = `${anchor.documentType}:${anchor.periodKey}`;
    const current = byBucket.get(key);
    if (!current || anchor.sequenceValue > current.sequenceValue) {
      byBucket.set(key, anchor);
    }
  }
  return byBucket;
}
