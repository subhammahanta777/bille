import "server-only";

import path from "node:path";

import { secretsDir } from "@/lib/api/secrets";

/** Owner-entered Client ID / Client Secret for the Xero OAuth app. */
export function xeroCredentialsPath(): string {
  return path.join(secretsDir(), "xero-credentials.json");
}

/** The current OAuth token set (access + refresh token) and connected tenant. */
export function xeroTokenPath(): string {
  return path.join(secretsDir(), "xero-tokens.json");
}

/** Per-document sync state and the client-to-contact id mapping. Not secret; not encrypted. */
export function xeroSyncStatePath(): string {
  return path.join(secretsDir(), "xero-sync.json");
}
