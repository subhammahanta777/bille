import "server-only";

/**
 * The API token store.
 *
 * Postgres-backed: `api_tokens` (`src/db/schema.ts`), migrated off
 * `.secrets/api-tokens.json` — Render's filesystem is disposable and a
 * redeploy silently revoked every issued API token (the file was simply
 * gone). Only the hash is ever written — see `tokens.ts`. `business_id` is
 * indexed and every query below is scoped by it, so one business's tokens
 * are never visible to another.
 */

import { randomUUID } from "node:crypto";

import { and, eq } from "drizzle-orm";

import { db } from "@/db/client";
import { apiTokens } from "@/db/schema";

import type { ApiScope } from "./scopes";
import { API_TOKEN_PREFIX, generateApiToken, hashApiToken, tokenSuffix } from "./tokens";

export interface ApiTokenRecord {
  id: string;
  /** The business this token authorises access to. Never crosses tenants. */
  businessId: string;
  name: string;
  tokenHash: string;
  /** Last 4 characters of the raw token, so the owner can tell tokens apart in a list. */
  suffix: string;
  scopes: ApiScope[];
  createdAt: string;
  createdByUserId: string | null;
  createdByName: string | null;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

function toRecord(row: typeof apiTokens.$inferSelect): ApiTokenRecord {
  return {
    id: row.id,
    businessId: row.businessId,
    name: row.name,
    tokenHash: row.tokenHash,
    suffix: row.suffix,
    scopes: row.scopes as ApiScope[],
    createdAt: row.createdAt.toISOString(),
    createdByUserId: row.createdByUserId,
    createdByName: row.createdByName,
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
  };
}

/**
 * Every token for one business, active and revoked, newest first. Scoped by
 * `businessId` so one business's owner can never list (or, via
 * `revokeApiToken`, touch) another business's tokens.
 */
export async function listApiTokens(businessId: string): Promise<ApiTokenRecord[]> {
  const rows = await db
    .select()
    .from(apiTokens)
    .where(eq(apiTokens.businessId, businessId))
    .orderBy(apiTokens.createdAt);
  return rows.map(toRecord).reverse();
}

export interface CreateApiTokenInput {
  businessId: string;
  name: string;
  scopes: ApiScope[];
  createdByUserId: string | null;
  createdByName: string | null;
}

/** Mints a token and stores its hash. The raw value is returned once and never again. */
export async function createApiToken(
  input: CreateApiTokenInput,
): Promise<{ record: ApiTokenRecord; token: string }> {
  const token = generateApiToken();
  const [row] = await db
    .insert(apiTokens)
    .values({
      id: randomUUID(),
      businessId: input.businessId,
      name: input.name,
      tokenHash: hashApiToken(token),
      suffix: tokenSuffix(token),
      scopes: input.scopes,
      createdByUserId: input.createdByUserId,
      createdByName: input.createdByName,
    })
    .returning();

  return { record: toRecord(row!), token };
}

/** Active (non-revoked) token matching a hash, or `null`. */
export async function findActiveApiTokenByHash(tokenHash: string): Promise<ApiTokenRecord | null> {
  const [row] = await db
    .select()
    .from(apiTokens)
    .where(and(eq(apiTokens.tokenHash, tokenHash)))
    .limit(1);
  if (!row || row.revokedAt) return null;
  return toRecord(row);
}

/** Best-effort last-used stamp. Failure here must never fail the request it is timing. */
export async function touchApiToken(id: string): Promise<void> {
  try {
    await db.update(apiTokens).set({ lastUsedAt: new Date() }).where(eq(apiTokens.id, id));
  } catch (error) {
    console.error("API token lastUsedAt could not be updated", { id, error });
  }
}

/**
 * Revokes a token. Idempotent: revoking twice is not an error.
 *
 * `businessId` is required and checked before anything is written: a token
 * belonging to another business is treated exactly like a nonexistent one
 * (returns `false`), so a cross-tenant id cannot be distinguished from a
 * wrong id, and cannot be revoked, listed, or otherwise touched.
 */
export async function revokeApiToken(id: string, businessId: string): Promise<boolean> {
  const [row] = await db
    .select({ revokedAt: apiTokens.revokedAt })
    .from(apiTokens)
    .where(and(eq(apiTokens.id, id), eq(apiTokens.businessId, businessId)))
    .limit(1);
  if (!row) return false;

  await db
    .update(apiTokens)
    .set({ revokedAt: row.revokedAt ?? new Date() })
    .where(and(eq(apiTokens.id, id), eq(apiTokens.businessId, businessId)));
  return true;
}

export async function deleteAllApiTokensForTesting(): Promise<void> {
  await db.delete(apiTokens);
}

export { API_TOKEN_PREFIX };
