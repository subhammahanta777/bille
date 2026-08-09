import "server-only";

/**
 * Document numbering (§4.2 — "an automatically generated sequential invoice
 * number following a configurable scheme (for example, INV-YY-NNN)", and §8 —
 * "Invoice numbering continuity should be preserved … without gaps or
 * duplicates").
 *
 * Allocation is a single `INSERT … ON CONFLICT DO UPDATE SET last_value =
 * last_value + 1 RETURNING`, which takes a row lock for the duration of the
 * statement. Two concurrent "issue this invoice" clicks therefore serialise on
 * that row and receive 7 and 8 — never 7 twice, and never 7 and 9. Reading the
 * maximum and adding one would race; a Postgres sequence would gap on rollback.
 *
 * Call `allocateNumber` **inside** the transaction that writes the document, so
 * a failed write gives the number back.
 */

import { and, eq, sql } from "drizzle-orm";

import { db, type Database, type Transaction } from "@/db/client";
import {
  numberingSequences,
  settings,
  type DocumentType,
  type NumberingScheme,
} from "@/db/schema";

import { DOCUMENT_TYPE_META } from "./types";

type Db = Database | Transaction;

/** The scheme applied when settings carry none for a type. */
export function defaultScheme(documentType: DocumentType): NumberingScheme {
  return {
    prefix: DOCUMENT_TYPE_META[documentType].prefix,
    padding: 3,
    reset: "yearly",
    format: "{prefix}-{yy}-{seq}",
  };
}

/** The period bucket a scheme counts within: "all", "2026" or "2026-08". */
export function periodKeyFor(scheme: NumberingScheme, on: Date = new Date()): string {
  if (scheme.reset === "never") return "all";
  const year = on.getUTCFullYear();
  if (scheme.reset === "yearly") return String(year);
  return `${year}-${String(on.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Renders a sequence value through a scheme's format string. */
export function renderNumber(
  scheme: NumberingScheme,
  sequenceValue: number,
  on: Date = new Date(),
): string {
  const year = on.getUTCFullYear();
  return scheme.format
    .replaceAll("{prefix}", scheme.prefix)
    .replaceAll("{yyyy}", String(year))
    .replaceAll("{yy}", String(year).slice(-2))
    .replaceAll("{mm}", String(on.getUTCMonth() + 1).padStart(2, "0"))
    .replaceAll("{seq}", String(sequenceValue).padStart(Math.max(scheme.padding, 1), "0"));
}

/** The configured scheme for one type, falling back to the built-in default. */
export async function schemeFor(
  documentType: DocumentType,
  businessId: string,
  conn: Db = db,
): Promise<NumberingScheme> {
  const [row] = await conn
    .select({ schemes: settings.numberingSchemes })
    .from(settings)
    .where(eq(settings.businessId, businessId))
    .limit(1);

  const configured = row?.schemes?.[documentType];
  if (!configured) return defaultScheme(documentType);

  // Settings are JSONB and therefore only as trustworthy as whatever wrote
  // them; every field is defaulted rather than assumed.
  return {
    prefix: configured.prefix || DOCUMENT_TYPE_META[documentType].prefix,
    padding: Number.isInteger(configured.padding) ? configured.padding : 3,
    reset: configured.reset ?? "yearly",
    format: configured.format || "{prefix}-{yy}-{seq}",
  };
}

export interface AllocatedNumber {
  number: string;
  sequenceValue: number;
  periodKey: string;
}

/**
 * Take the next number for `documentType`, scoped to `businessId`. Atomic;
 * see the module note. The unique index behind the upsert is
 * (business_id, document_type, period_key) — two businesses can both be on
 * "INV-001" without colliding.
 */
export async function allocateNumber(
  documentType: DocumentType,
  businessId: string,
  conn: Db = db,
  on: Date = new Date(),
): Promise<AllocatedNumber> {
  const scheme = await schemeFor(documentType, businessId, conn);
  const periodKey = periodKeyFor(scheme, on);

  const [row] = await conn
    .insert(numberingSequences)
    .values({ businessId, documentType, periodKey, lastValue: 1 })
    .onConflictDoUpdate({
      target: [
        numberingSequences.businessId,
        numberingSequences.documentType,
        numberingSequences.periodKey,
      ],
      set: {
        lastValue: sql`${numberingSequences.lastValue} + 1`,
        updatedAt: new Date(),
      },
    })
    .returning({ lastValue: numberingSequences.lastValue });

  if (!row) throw new Error(`Could not allocate a ${documentType} number.`);

  return {
    number: renderNumber(scheme, row.lastValue, on),
    sequenceValue: row.lastValue,
    periodKey,
  };
}

/** What the next number *would* be, for the editor's preview. Allocates nothing. */
export async function peekNextNumber(
  documentType: DocumentType,
  businessId: string,
  conn: Db = db,
  on: Date = new Date(),
): Promise<string> {
  const scheme = await schemeFor(documentType, businessId, conn);
  const periodKey = periodKeyFor(scheme, on);

  const [row] = await conn
    .select({ lastValue: numberingSequences.lastValue })
    .from(numberingSequences)
    .where(
      and(
        eq(numberingSequences.businessId, businessId),
        eq(numberingSequences.documentType, documentType),
        eq(numberingSequences.periodKey, periodKey),
      ),
    )
    .limit(1);

  return renderNumber(scheme, (row?.lastValue ?? 0) + 1, on);
}
