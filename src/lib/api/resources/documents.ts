import "server-only";

/**
 * Document access for the public API: list, read, create and issue.
 *
 * A parallel path to `src/lib/documents/**`, not a wrapper — see the module
 * note in `./clients.ts` for why. The pieces that are pure business logic
 * (validation, totals, numbering, the money engine) are reused unmodified from
 * `src/lib/documents/schema.ts` and `src/lib/documents/numbering.ts`; only the
 * outer shell — the RBAC guard and the Server Action plumbing (`redirect()`,
 * `refresh()`, `next/cache`) — is rewritten, because that shell is cookie- and
 * navigation-bound in a way an API response can never be.
 *
 * Editing an already-issued document, converting between types, duplicating and
 * deleting are deliberately not exposed here. An issued document's figures are
 * frozen by design (`saveDocumentAction`'s own rule); conversion and duplication
 * are editorial workflows with no obvious "external system" caller. Draft
 * create + edit + issue + record payment covers §5's brief — "an API for
 * integration with external systems and online stores" raising orders as
 * invoices — without re-implementing the whole editor surface a second time.
 */

import { and, count, desc, eq, type SQL } from "drizzle-orm";

import { db } from "@/db/client";
import {
  clients,
  documentLineItems,
  documents,
  settings,
  themes,
  type Document,
  type DocumentLineItem,
  type DocumentStatus,
  type DocumentType,
  type StoredTaxBreakdownRow,
} from "@/db/schema";
import { record as recordAudit } from "@/lib/audit/log";
import { documentInputSchema, totalsFor, type DocumentInput } from "@/lib/documents/schema";
import { DOCUMENT_TYPE_META, isUuid, todayIso } from "@/lib/documents/types";
import { allocateNumber } from "@/lib/documents/numbering";
import { add, money, toMajorString } from "@/lib/money/money";

import { moneyJson, type MoneyJson } from "../money-json";
import { paginate, type Page, type PageParams } from "../pagination";

/* -------------------------------------------------------------------------- */
/* List                                                                       */
/* -------------------------------------------------------------------------- */

export interface ListDocumentsOptions extends PageParams {
  documentType?: DocumentType;
  status?: DocumentStatus;
  clientId?: string;
}

export interface DocumentSummaryJson {
  id: string;
  documentType: DocumentType;
  status: DocumentStatus;
  number: string | null;
  clientId: string | null;
  issueDate: string;
  dueDate: string | null;
  currency: string;
  total: MoneyJson;
  createdAt: string;
  updatedAt: string;
}

function summarise(row: Document): DocumentSummaryJson {
  return {
    id: row.id,
    documentType: row.documentType,
    status: row.status,
    number: row.number,
    clientId: row.clientId,
    issueDate: row.issueDate,
    dueDate: row.dueDate,
    currency: row.currency,
    total: moneyJson(money(row.totalAmount, row.currency)),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listDocumentsApi(
  businessId: string,
  options: ListDocumentsOptions,
): Promise<Page<DocumentSummaryJson>> {
  const conditions: SQL[] = [eq(documents.businessId, businessId)];
  if (options.documentType) conditions.push(eq(documents.documentType, options.documentType));
  if (options.status) conditions.push(eq(documents.status, options.status));
  if (options.clientId) conditions.push(eq(documents.clientId, options.clientId));

  const where = and(...conditions);

  const [rows, [totalRow]] = await Promise.all([
    db
      .select()
      .from(documents)
      .where(where)
      .orderBy(desc(documents.issueDate), desc(documents.createdAt))
      .limit(options.limit)
      .offset(options.offset),
    db.select({ value: count() }).from(documents).where(where),
  ]);

  return paginate(rows.map(summarise), options, totalRow?.value ?? 0);
}

/* -------------------------------------------------------------------------- */
/* Detail                                                                     */
/* -------------------------------------------------------------------------- */

export interface DocumentLineJson {
  id: string;
  productId: string | null;
  description: string;
  quantity: string;
  unit: string | null;
  unitPrice: string;
  discountPercent: string;
  taxRatePercent: string;
  net: MoneyJson;
  tax: MoneyJson;
  total: MoneyJson;
}

export interface DocumentDetailJson extends DocumentSummaryJson {
  reference: string | null;
  deliveryDate: string | null;
  notes: string | null;
  footerText: string | null;
  paymentInstructions: string | null;
  taxBreakdown: StoredTaxBreakdownRow[];
  subtotal: MoneyJson;
  discountTotal: MoneyJson;
  netTotal: MoneyJson;
  taxTotal: MoneyJson;
  depositAmount: MoneyJson;
  depositPercent: string | null;
  sentAt: string | null;
  paidAt: string | null;
  client: {
    id: string;
    companyName: string;
    contactPerson: string | null;
    email: string | null;
  } | null;
  lines: DocumentLineJson[];
}

function lineJson(line: DocumentLineItem): DocumentLineJson {
  const currency = line.currency;
  return {
    id: line.id,
    productId: line.productId,
    description: line.description,
    quantity: line.quantity,
    unit: line.unit,
    unitPrice: line.unitPrice,
    discountPercent: line.discountPercent,
    taxRatePercent: line.taxRatePercent,
    net: moneyJson(money(line.lineNetAmount, currency)),
    tax: moneyJson(money(line.lineTaxAmount, currency)),
    total: moneyJson(money(line.lineTotalAmount, currency)),
  };
}

export async function getDocumentApi(
  id: string,
  businessId: string,
): Promise<DocumentDetailJson | null> {
  if (!isUuid(id)) return null;

  const [row] = await db
    .select({
      document: documents,
      clientId: clients.id,
      clientName: clients.companyName,
      clientContact: clients.contactPerson,
      clientEmail: clients.email,
    })
    .from(documents)
    .leftJoin(clients, eq(clients.id, documents.clientId))
    .where(and(eq(documents.id, id), eq(documents.businessId, businessId)))
    .limit(1);

  if (!row) return null;

  const lines = await db
    .select()
    .from(documentLineItems)
    .where(eq(documentLineItems.documentId, id))
    .orderBy(documentLineItems.sortOrder);

  const d = row.document;
  const currency = d.currency;

  return {
    ...summarise(d),
    reference: d.reference,
    deliveryDate: d.deliveryDate,
    notes: d.notes,
    footerText: d.footerText,
    paymentInstructions: d.paymentInstructions,
    taxBreakdown: d.taxBreakdown ?? [],
    subtotal: moneyJson(money(d.subtotalAmount, currency)),
    discountTotal: moneyJson(money(d.discountTotalAmount, currency)),
    netTotal: moneyJson(money(d.netTotalAmount, currency)),
    taxTotal: moneyJson(money(d.taxTotalAmount, currency)),
    depositAmount: moneyJson(money(d.depositAmount, currency)),
    depositPercent: d.depositPercent,
    sentAt: d.sentAt?.toISOString() ?? null,
    paidAt: d.paidAt?.toISOString() ?? null,
    client: row.clientId
      ? {
          id: row.clientId,
          companyName: row.clientName!,
          contactPerson: row.clientContact,
          email: row.clientEmail,
        }
      : null,
    lines: lines.map(lineJson),
  };
}

/** Raw row, for callers (the Xero sync) that want the `Document` shape, not the JSON one. */
export async function getDocumentRow(id: string, businessId: string): Promise<Document | null> {
  if (!isUuid(id)) return null;
  const [row] = await db
    .select()
    .from(documents)
    .where(and(eq(documents.id, id), eq(documents.businessId, businessId)))
    .limit(1);
  return row ?? null;
}

/* -------------------------------------------------------------------------- */
/* Create                                                                     */
/* -------------------------------------------------------------------------- */

export type DocumentValidationError = { ok: false; issues: Record<string, string> };

function fieldErrors(error: import("zod").ZodError): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "(root)";
    if (!(key in errors)) errors[key] = issue.message;
  }
  return errors;
}

export function parseDocumentInput(
  payload: unknown,
): { ok: true; data: DocumentInput } | DocumentValidationError {
  const parsed = documentInputSchema.safeParse(payload);
  if (!parsed.success) return { ok: false, issues: fieldErrors(parsed.error) };
  return { ok: true, data: parsed.data };
}

/** Types the API create endpoint accepts. Credit notes are raised by conversion, not this API. */
export const API_CREATABLE_DOCUMENT_TYPES: readonly DocumentType[] = [
  "invoice",
  "estimate",
  "pro_forma",
  "purchase_order",
  "delivery_note",
];

function issuedStatus(type: DocumentType, dueDate: string | null): DocumentStatus {
  if (!DOCUMENT_TYPE_META[type].billable) return "sent";
  if (dueDate && dueDate < todayIso()) return "overdue";
  return "unpaid";
}

async function defaultThemeId(businessId: string): Promise<string | null> {
  const [row] = await db
    .select({ id: settings.defaultThemeId })
    .from(settings)
    .where(eq(settings.businessId, businessId))
    .limit(1);
  if (row?.id) return row.id;

  const [fallback] = await db
    .select({ id: themes.id })
    .from(themes)
    .where(
      and(
        eq(themes.businessId, businessId),
        eq(themes.isDefault, true),
        eq(themes.scope, "account"),
      ),
    )
    .limit(1);
  return fallback?.id ?? null;
}

export class DocumentCreateError extends Error {}

/**
 * Creates a document. `issue: true` allocates its number and moves it out of
 * draft in the same transaction, mirroring `saveDocumentAction`'s `intent`.
 */
export async function createDocumentApi(
  input: DocumentInput,
  options: { issue: boolean; actorUserId: string | null },
  businessId: string,
): Promise<DocumentDetailJson> {
  if (options.issue && !input.clientId) {
    throw new DocumentCreateError("Choose a client before issuing this document.");
  }

  // A client id from another business must not be linkable into this
  // business's document — `getDocumentApi` joins on `clients` with no
  // business filter of its own, so an unchecked cross-tenant id here would
  // leak that other business's client name/contact/email through the
  // document response.
  if (input.clientId) {
    const [ownedClient] = await db
      .select({ id: clients.id })
      .from(clients)
      .where(and(eq(clients.id, input.clientId), eq(clients.businessId, businessId)))
      .limit(1);
    if (!ownedClient) throw new DocumentCreateError("That client could not be found.");
  }

  const totals = totalsFor(input);
  const taxBreakdown: StoredTaxBreakdownRow[] = totals.taxBreakdown.map((row) => ({
    ratePercent: row.ratePercent,
    netAmount: row.net.amount,
    taxAmount: row.tax.amount,
  }));

  const themeId = input.themeId || (await defaultThemeId(businessId));
  const dueDate = input.dueDate || null;

  const documentId = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(documents)
      .values({
        businessId,
        documentType: input.documentType,
        clientId: input.clientId ?? null,
        status: "draft",
        issueDate: input.issueDate,
        deliveryDate: input.deliveryDate || null,
        dueDate,
        currency: input.currency,
        subtotalAmount: totals.subtotal.amount,
        discountTotalAmount: totals.discountTotal.amount,
        netTotalAmount: totals.netTotal.amount,
        taxTotalAmount: totals.taxTotal.amount,
        totalAmount: totals.total.amount,
        depositAmount: totals.deposit?.amount ?? 0,
        depositPercent: input.depositPercent || null,
        taxBreakdown,
        notes: input.notes || null,
        footerText: input.footerText || null,
        paymentInstructions: input.paymentInstructions || null,
        reference: input.reference || null,
        themeId: themeId ?? null,
        createdByUserId: options.actorUserId,
      })
      .returning({ id: documents.id });
    if (!created) throw new DocumentCreateError("The document row was not created.");

    await tx.insert(documentLineItems).values(
      input.lines.map((line, index) => {
        const computed = totals.lines[index]!;
        return {
          documentId: created.id,
          productId: line.productId || null,
          description: line.description,
          quantity: line.quantity,
          unit: line.unit || null,
          unitPrice: line.unitPrice,
          discountPercent: line.discountPercent || "0",
          taxRatePercent: line.taxRatePercent || "0",
          currency: input.currency,
          lineSubtotalAmount: computed.gross.amount,
          lineDiscountAmount: computed.discount.amount,
          lineNetAmount: computed.net.amount,
          lineTaxAmount: computed.tax.amount,
          lineTotalAmount: add(computed.net, computed.tax).amount,
          sortOrder: index,
        };
      }),
    );

    if (options.issue) {
      const allocated = await allocateNumber(input.documentType, businessId, tx);
      await tx
        .update(documents)
        .set({
          number: allocated.number,
          sequenceValue: allocated.sequenceValue,
          sequencePeriodKey: allocated.periodKey,
          status: issuedStatus(input.documentType, dueDate),
          sentAt: new Date(),
        })
        .where(eq(documents.id, created.id));
    }

    return created.id;
  });

  await recordAudit({
    entityType: "documents",
    entityId: documentId,
    action: options.issue ? "created" : "created",
    summary: `${DOCUMENT_TYPE_META[input.documentType].label} ${
      options.issue ? "issued" : "created as a draft"
    } via the API.`,
    after: { total: toMajorString(totals.total), currency: input.currency, lines: input.lines.length },
    userId: options.actorUserId,
  });

  const detail = await getDocumentApi(documentId, businessId);
  if (!detail) throw new DocumentCreateError("The document could not be reloaded after creation.");
  return detail;
}

/* -------------------------------------------------------------------------- */
/* Issue                                                                      */
/* -------------------------------------------------------------------------- */

export class DocumentIssueError extends Error {}

/** Issues a draft: allocates its number and moves it out of `draft`. Mirrors `issueDocumentAction`. */
export async function issueDocumentApi(
  documentId: string,
  actor: { userId: string | null },
  businessId: string,
): Promise<DocumentDetailJson> {
  if (!isUuid(documentId)) throw new DocumentIssueError("Unknown document.");

  const number = await db.transaction(async (tx) => {
    const [document] = await tx
      .select()
      .from(documents)
      .where(and(eq(documents.id, documentId), eq(documents.businessId, businessId)))
      .limit(1);
    // Same message for "doesn't exist" and "belongs to another business" —
    // a wrong-tenant id must not be distinguishable from a nonexistent one.
    if (!document) throw new DocumentIssueError("Unknown document.");
    if (document.status !== "draft") return document.number;
    if (!document.clientId) {
      throw new DocumentIssueError("Choose a client before issuing this document.");
    }

    const allocated = document.number
      ? { number: document.number, sequenceValue: document.sequenceValue, periodKey: document.sequencePeriodKey }
      : await allocateNumber(document.documentType, businessId, tx);

    await tx
      .update(documents)
      .set({
        number: allocated.number,
        sequenceValue: allocated.sequenceValue,
        sequencePeriodKey: allocated.periodKey,
        status: issuedStatus(document.documentType, document.dueDate),
        sentAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(documents.id, documentId));

    return allocated.number;
  });

  await recordAudit({
    entityType: "documents",
    entityId: documentId,
    action: "status_changed",
    summary: number ? `Issued as ${number} via the API.` : "Issued via the API.",
    userId: actor.userId,
  });

  const detail = await getDocumentApi(documentId, businessId);
  if (!detail) throw new DocumentIssueError("The document could not be reloaded after issuing.");
  return detail;
}
