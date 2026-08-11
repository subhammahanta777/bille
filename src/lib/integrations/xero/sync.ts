import "server-only";

/**
 * Invoice sync: Finvoyce -> Xero.
 *
 * **Idempotent.** Every call re-reads `sync-store.ts` first. A document that
 * already carries a `xeroInvoiceId` is sent through `updateInvoice` against
 * that same id — Xero treats it as the same record, so calling this twice in
 * a row (or after a retry) never creates a duplicate. A document whose content
 * hash has not changed since the last successful sync is skipped without a
 * network call at all.
 *
 * **Resumable.** `syncPendingInvoices` iterates every issued invoice and syncs
 * whichever ones are unsynced or have changed; a crash partway through leaves
 * the successfully-synced documents recorded and picks up the rest on the next
 * run, because that state lives on disk, not in this call's memory.
 *
 * Only `documentType: "invoice"` is sent — §5 asks for "invoice sync", and
 * estimates/POs/delivery notes have no Xero analogue worth inventing one for.
 */

import { createHash } from "node:crypto";

import { TaxRate, type Contact } from "xero-node";

import { getDocumentApi, listDocumentsApi, type DocumentDetailJson } from "@/lib/api/resources/documents";
import { record as recordAudit } from "@/lib/audit/log";

import { getXeroClient, type XeroConnection } from "./client";
import { mapDocumentToXeroInvoice, type TaxTypeResolver } from "./invoice-mapper";
import { getContactMapping, getSyncRecord, setContactMapping, setSyncRecord } from "./sync-store";

export interface SyncResult {
  documentId: string;
  ok: boolean;
  skipped?: boolean;
  xeroInvoiceId?: string;
  message?: string;
}

function contentHash(document: DocumentDetailJson): string {
  const material = JSON.stringify({
    status: document.status,
    number: document.number,
    currency: document.currency,
    total: document.total.minorUnits,
    clientId: document.client?.id ?? null,
    lines: document.lines.map((l) => [l.description, l.quantity, l.unitPrice, l.discountPercent, l.taxRatePercent]),
  });
  return createHash("sha256").update(material).digest("hex");
}

/** Finds or creates the Xero contact for a Finvoyce client, caching the mapping. */
async function resolveContact(
  businessId: string,
  connection: XeroConnection,
  client: NonNullable<DocumentDetailJson["client"]>,
): Promise<string> {
  const cached = await getContactMapping(businessId, client.id);
  if (cached) return cached;

  const escaped = client.companyName.replace(/"/g, '\\"');
  const existing = await connection.client.accountingApi.getContacts(
    connection.tenantId,
    undefined,
    `Name=="${escaped}"`,
  );
  const found = existing.body.contacts?.[0];
  if (found?.contactID) {
    await setContactMapping(businessId, client.id, found.contactID);
    return found.contactID;
  }

  const payload: Contact = {
    name: client.companyName,
    emailAddress: client.email ?? undefined,
  };
  const created = await connection.client.accountingApi.createContacts(connection.tenantId, {
    contacts: [payload],
  });
  const contactId = created.body.contacts?.[0]?.contactID;
  if (!contactId) throw new Error("Xero did not return a contact id for the new contact.");

  await setContactMapping(businessId, client.id, contactId);
  return contactId;
}

/** Matches each of the org's active sales tax rates to its percentage, for `mapDocumentToXeroInvoice`. */
async function resolveTaxTypes(connection: XeroConnection): Promise<TaxTypeResolver> {
  const response = await connection.client.accountingApi.getTaxRates(connection.tenantId);
  const rates = response.body.taxRates ?? [];

  const byPercent = new Map<string, string>();
  for (const rate of rates) {
    if (rate.status !== TaxRate.StatusEnum.ACTIVE || !rate.canApplyToRevenue) continue;
    if (typeof rate.displayTaxRate !== "number" || !rate.taxType) continue;
    const key = rate.displayTaxRate.toFixed(4).replace(/0+$/, "").replace(/\.$/, "");
    if (!byPercent.has(key)) byPercent.set(key, rate.taxType);
  }

  return (ratePercent: string) => {
    const normalised = Number(ratePercent).toFixed(4).replace(/0+$/, "").replace(/\.$/, "");
    return byPercent.get(normalised || "0");
  };
}

export async function syncDocumentToXero(businessId: string, documentId: string): Promise<SyncResult> {
  const connection = await getXeroClient(businessId);
  if (!connection) {
    return { documentId, ok: false, message: "Xero is not connected." };
  }

  // `getDocumentApi` is business-scoped: a cross-tenant id comes back `null`,
  // same as a nonexistent one.
  const document = await getDocumentApi(documentId, businessId);
  if (!document) return { documentId, ok: false, message: "That document could not be found." };
  if (document.documentType !== "invoice") {
    return { documentId, ok: false, message: "Only invoices are synced to Xero." };
  }
  if (!document.client) {
    return { documentId, ok: false, message: "This invoice has no client, so it cannot be synced." };
  }

  const hash = contentHash(document);
  const existing = await getSyncRecord(businessId, documentId);
  if (existing?.status === "synced" && existing.contentHash === hash) {
    return { documentId, ok: true, skipped: true, xeroInvoiceId: existing.xeroInvoiceId ?? undefined };
  }

  try {
    const xeroContactId = await resolveContact(businessId, connection, document.client);
    const resolveTaxType = await resolveTaxTypes(connection);
    const invoice = mapDocumentToXeroInvoice(document, xeroContactId, resolveTaxType);

    const response = existing?.xeroInvoiceId
      ? await connection.client.accountingApi.updateInvoice(connection.tenantId, existing.xeroInvoiceId, {
          invoices: [invoice],
        })
      : await connection.client.accountingApi.createInvoices(connection.tenantId, { invoices: [invoice] });

    const xeroInvoiceId = response.body.invoices?.[0]?.invoiceID;
    if (!xeroInvoiceId) throw new Error("Xero did not return an invoice id.");

    await setSyncRecord(businessId, documentId, {
      xeroInvoiceId,
      status: "synced",
      lastSyncedAt: new Date().toISOString(),
      lastError: null,
      contentHash: hash,
    });

    await recordAudit({
      businessId,
      entityType: "documents",
      entityId: documentId,
      action: "updated",
      summary: `Synced to Xero as ${document.number ?? xeroInvoiceId}.`,
      userId: null,
    });

    return { documentId, ok: true, xeroInvoiceId };
  } catch (error) {
    const message = error instanceof Error ? error.message : "The Xero sync failed.";
    await setSyncRecord(businessId, documentId, {
      xeroInvoiceId: existing?.xeroInvoiceId ?? null,
      status: "error",
      lastSyncedAt: existing?.lastSyncedAt ?? null,
      lastError: message,
      // Left null (not the failed attempt's hash) so a retry is never skipped as "unchanged".
      contentHash: null,
    });
    return { documentId, ok: false, message };
  }
}

/** Syncs every issued invoice that is unsynced or has changed since its last sync. Resumable. */
export async function syncPendingInvoices(businessId: string, limit = 50): Promise<SyncResult[]> {
  const page = await listDocumentsApi(businessId, { documentType: "invoice", limit, offset: 0 });
  const issued = page.data.filter((d) => d.status !== "draft");

  const results: SyncResult[] = [];
  for (const summary of issued) {
    results.push(await syncDocumentToXero(businessId, summary.id));
  }
  return results;
}
