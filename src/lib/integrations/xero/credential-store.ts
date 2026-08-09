import "server-only";

/**
 * The Xero OAuth app's Client ID / Client Secret, entered by the owner (§5:
 * "accounting integrations comparable to the existing Xero synchronization").
 *
 * Never invented, requested or hardcoded here — this module only ever stores
 * what `POST /api/v1/integrations/xero/credentials` receives from the owner.
 * Postgres-backed: one row per business in `xero_credentials`
 * (`src/db/schema.ts`), migrated off `.secrets/xero-credentials-<businessId>.json`
 * — Render's filesystem is disposable and a redeploy silently lost every
 * connected Xero app. The secret is sealed the same way it was on disk (see
 * `src/lib/api/secrets.ts`).
 */

import { eq } from "drizzle-orm";

import { db } from "@/db/client";
import { xeroCredentials } from "@/db/schema";
import { openSecret, sealSecret, encryptionAvailable } from "@/lib/api/secrets";

export interface XeroCredentials {
  clientId: string;
  clientSecret: string;
}

export async function readXeroCredentials(businessId: string): Promise<XeroCredentials | null> {
  const [row] = await db
    .select()
    .from(xeroCredentials)
    .where(eq(xeroCredentials.businessId, businessId))
    .limit(1);
  if (!row) return null;
  return {
    clientId: row.clientId,
    clientSecret: openSecret(row.clientSecret),
  };
}

export async function writeXeroCredentials(
  businessId: string,
  input: XeroCredentials,
): Promise<{ encrypted: boolean }> {
  const sealed = sealSecret(input.clientSecret);
  const values = {
    clientId: input.clientId.trim(),
    clientSecret: sealed.value,
    updatedAt: new Date(),
  };

  await db
    .insert(xeroCredentials)
    .values({ businessId, ...values })
    .onConflictDoUpdate({ target: xeroCredentials.businessId, set: values });

  return { encrypted: sealed.encrypted };
}

export async function clearXeroCredentials(businessId: string): Promise<void> {
  await db.delete(xeroCredentials).where(eq(xeroCredentials.businessId, businessId));
}

export { encryptionAvailable as xeroEncryptionAvailable };
