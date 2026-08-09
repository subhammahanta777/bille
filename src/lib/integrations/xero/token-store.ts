import "server-only";

/** The connected Xero organisation's OAuth token set. `.secrets/xero-tokens.json`, sealed. */

import { deleteJsonFile, openSecret, readJsonFile, sealSecret, writeJsonFile } from "@/lib/api/secrets";

import { xeroTokenPath } from "./paths";

export interface XeroTokenSet {
  accessToken: string;
  refreshToken: string;
  /** Epoch seconds. */
  expiresAt: number;
  idToken: string | null;
  tenantId: string;
  tenantName: string;
  connectedAt: string;
}

interface StoredFile {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  idToken: string | null;
  tenantId: string;
  tenantName: string;
  connectedAt: string;
}

export async function readXeroTokenSet(businessId: string): Promise<XeroTokenSet | null> {
  const stored = await readJsonFile<StoredFile>(xeroTokenPath(businessId));
  if (!stored) return null;
  return {
    ...stored,
    accessToken: openSecret(stored.accessToken),
    refreshToken: openSecret(stored.refreshToken),
  };
}

export async function writeXeroTokenSet(businessId: string, tokenSet: XeroTokenSet): Promise<void> {
  const file: StoredFile = {
    ...tokenSet,
    accessToken: sealSecret(tokenSet.accessToken).value,
    refreshToken: sealSecret(tokenSet.refreshToken).value,
  };
  await writeJsonFile(xeroTokenPath(businessId), file);
}

export async function clearXeroTokenSet(businessId: string): Promise<void> {
  await deleteJsonFile(xeroTokenPath(businessId));
}
