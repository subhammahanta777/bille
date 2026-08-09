import "server-only";

/**
 * The connected Xero organisation's OAuth token set.
 *
 * Postgres-backed: one row per business in `xero_tokens` (`src/db/schema.ts`),
 * migrated off `.secrets/xero-tokens-<businessId>.json` — Render's filesystem
 * is disposable and a redeploy silently disconnected every business's Xero
 * integration. Sealed the same way it was on disk (see `src/lib/api/secrets.ts`).
 */

import { eq } from "drizzle-orm";

import { db } from "@/db/client";
import { xeroTokens } from "@/db/schema";
import { openSecret, sealSecret } from "@/lib/api/secrets";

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

export async function readXeroTokenSet(businessId: string): Promise<XeroTokenSet | null> {
  const [row] = await db.select().from(xeroTokens).where(eq(xeroTokens.businessId, businessId)).limit(1);
  if (!row) return null;
  return {
    accessToken: openSecret(row.accessToken),
    refreshToken: openSecret(row.refreshToken),
    expiresAt: row.expiresAt,
    idToken: row.idToken,
    tenantId: row.tenantId,
    tenantName: row.tenantName,
    connectedAt: row.connectedAt.toISOString(),
  };
}

export async function writeXeroTokenSet(businessId: string, tokenSet: XeroTokenSet): Promise<void> {
  const values = {
    accessToken: sealSecret(tokenSet.accessToken).value,
    refreshToken: sealSecret(tokenSet.refreshToken).value,
    expiresAt: tokenSet.expiresAt,
    idToken: tokenSet.idToken,
    tenantId: tokenSet.tenantId,
    tenantName: tokenSet.tenantName,
    connectedAt: new Date(tokenSet.connectedAt),
  };

  await db
    .insert(xeroTokens)
    .values({ businessId, ...values })
    .onConflictDoUpdate({ target: xeroTokens.businessId, set: values });
}

export async function clearXeroTokenSet(businessId: string): Promise<void> {
  await db.delete(xeroTokens).where(eq(xeroTokens.businessId, businessId));
}
