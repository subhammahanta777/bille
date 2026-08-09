import "server-only";

/**
 * The Xero OAuth app's Client ID / Client Secret, entered by the owner (§5:
 * "accounting integrations comparable to the existing Xero synchronization").
 *
 * Never invented, requested or hardcoded here — this module only ever stores
 * what `POST /api/v1/integrations/xero/credentials` receives from the owner.
 * Same storage shape as `src/lib/email/credential-store.ts`: no `settings`
 * column exists for this (see `src/lib/api/secrets.ts`), so it lives in
 * `.secrets/xero-credentials.json`, the secret sealed with `API_SECRET_KEY`
 * when one is configured.
 */

import { openSecret, readJsonFile, sealSecret, writeJsonFile, deleteJsonFile, encryptionAvailable } from "@/lib/api/secrets";

import { xeroCredentialsPath } from "./paths";

export interface XeroCredentials {
  clientId: string;
  clientSecret: string;
}

interface StoredFile {
  clientId: string;
  clientSecret: string;
  updatedAt: string;
}

export async function readXeroCredentials(businessId: string): Promise<XeroCredentials | null> {
  const stored = await readJsonFile<StoredFile>(xeroCredentialsPath(businessId));
  if (!stored) return null;
  return {
    clientId: stored.clientId,
    clientSecret: openSecret(stored.clientSecret),
  };
}

export async function writeXeroCredentials(
  businessId: string,
  input: XeroCredentials,
): Promise<{ encrypted: boolean }> {
  const sealed = sealSecret(input.clientSecret);
  const file: StoredFile = {
    clientId: input.clientId.trim(),
    clientSecret: sealed.value,
    updatedAt: new Date().toISOString(),
  };
  await writeJsonFile(xeroCredentialsPath(businessId), file);
  return { encrypted: sealed.encrypted };
}

export async function clearXeroCredentials(businessId: string): Promise<void> {
  await deleteJsonFile(xeroCredentialsPath(businessId));
}

export { encryptionAvailable as xeroEncryptionAvailable };
