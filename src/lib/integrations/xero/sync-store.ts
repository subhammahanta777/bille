import "server-only";

/**
 * Xero sync state: `.secrets/xero-sync.json`.
 *
 * What makes a sync **idempotent and resumable**: every document's outcome
 * (its Xero invoice id, when it last synced, its content hash) is durable
 * here, keyed by the Finvoyce document id. Re-running a sync — after a crash, a
 * network blip, or just calling it twice — re-reads this file first: a
 * document already carrying a `xeroInvoiceId` is *updated* in Xero (same
 * InvoiceID, so Xero treats it as the same record) rather than re-created, and
 * a document whose `contentHash` has not changed since the last successful
 * sync is skipped entirely. Nothing here is secret, so unlike
 * `credential-store.ts` / `token-store.ts` it is not sealed.
 */

import { readJsonFile, writeJsonFile } from "@/lib/api/secrets";

import { xeroSyncStatePath } from "./paths";

export type XeroSyncStatus = "synced" | "error";

export interface XeroDocumentSyncRecord {
  xeroInvoiceId: string | null;
  status: XeroSyncStatus;
  lastSyncedAt: string | null;
  lastError: string | null;
  /** Hash of the fields that were sent, so an unchanged document is skipped on a re-run. */
  contentHash: string | null;
}

interface StoreFile {
  documents: Record<string, XeroDocumentSyncRecord>;
  /** Finvoyce client id -> Xero ContactID, so a contact is looked up / created once. */
  contacts: Record<string, string>;
}

let writeQueue: Promise<unknown> = Promise.resolve();
function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const next = writeQueue.then(fn, fn);
  writeQueue = next.catch(() => undefined);
  return next;
}

async function readStore(businessId: string): Promise<StoreFile> {
  const stored = await readJsonFile<StoreFile>(xeroSyncStatePath(businessId));
  return stored ?? { documents: {}, contacts: {} };
}

export async function getSyncRecord(
  businessId: string,
  documentId: string,
): Promise<XeroDocumentSyncRecord | null> {
  const store = await readStore(businessId);
  return store.documents[documentId] ?? null;
}

export async function listSyncRecords(businessId: string): Promise<Record<string, XeroDocumentSyncRecord>> {
  const store = await readStore(businessId);
  return store.documents;
}

export async function setSyncRecord(
  businessId: string,
  documentId: string,
  record: XeroDocumentSyncRecord,
): Promise<void> {
  await enqueue(async () => {
    const store = await readStore(businessId);
    store.documents[documentId] = record;
    await writeJsonFile(xeroSyncStatePath(businessId), store);
  });
}

export async function getContactMapping(businessId: string, clientId: string): Promise<string | null> {
  const store = await readStore(businessId);
  return store.contacts[clientId] ?? null;
}

export async function setContactMapping(
  businessId: string,
  clientId: string,
  xeroContactId: string,
): Promise<void> {
  await enqueue(async () => {
    const store = await readStore(businessId);
    store.contacts[clientId] = xeroContactId;
    await writeJsonFile(xeroSyncStatePath(businessId), store);
  });
}
