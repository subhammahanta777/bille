import "server-only";

/**
 * The API token store: `.secrets/api-tokens.json`, an array of issued tokens.
 *
 * Only the hash is ever written — see `tokens.ts`. There is no `api_tokens`
 * table (see `secrets.ts`'s module note on why this is a file); the shape below
 * is what that table's rows would hold. Writes are infrequent (an owner
 * creating or revoking a token, not a per-request path) so a read-modify-write
 * against the whole file, guarded by an in-process write queue, is simplest —
 * no need for row-level locking on what is at most a few dozen records.
 *
 * ponytail: a single JSON file re-read on every authenticated API request is a
 * few hundred microseconds of disk I/O per call. Fine at self-hosted scale;
 * move to a real table (or at least an in-memory cache invalidated on write) if
 * request volume ever makes that measurable.
 */

import { randomUUID } from "node:crypto";
import path from "node:path";

import type { ApiScope } from "./scopes";
import { deleteJsonFile, ensureSecretsDir, readJsonFile, secretsDir, writeJsonFile } from "./secrets";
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

function storePath(): string {
  return path.join(secretsDir(), "api-tokens.json");
}

async function readAll(): Promise<ApiTokenRecord[]> {
  await ensureSecretsDir();
  return (await readJsonFile<ApiTokenRecord[]>(storePath())) ?? [];
}

/** Serialises writers so two near-simultaneous creates cannot clobber each other. */
let writeQueue: Promise<unknown> = Promise.resolve();
function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const next = writeQueue.then(fn, fn);
  writeQueue = next.catch(() => undefined);
  return next;
}

/**
 * Every token for one business, active and revoked, newest first. Never
 * carries the raw secret. Scoped by `businessId` so one business's owner can
 * never list (or, via `revokeApiToken`, touch) another business's tokens.
 */
export async function listApiTokens(businessId: string): Promise<ApiTokenRecord[]> {
  const all = await readAll();
  return all
    .filter((row) => row.businessId === businessId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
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
  return enqueue(async () => {
    const token = generateApiToken();
    const record: ApiTokenRecord = {
      id: randomUUID(),
      businessId: input.businessId,
      name: input.name,
      tokenHash: hashApiToken(token),
      suffix: tokenSuffix(token),
      scopes: input.scopes,
      createdAt: new Date().toISOString(),
      createdByUserId: input.createdByUserId,
      createdByName: input.createdByName,
      lastUsedAt: null,
      revokedAt: null,
    };

    const all = await readAll();
    all.push(record);
    await writeJsonFile(storePath(), all);

    return { record, token };
  });
}

/** Active (non-revoked) token matching a hash, or `null`. */
export async function findActiveApiTokenByHash(tokenHash: string): Promise<ApiTokenRecord | null> {
  const all = await readAll();
  return all.find((row) => row.tokenHash === tokenHash && !row.revokedAt) ?? null;
}

/** Best-effort last-used stamp. Failure here must never fail the request it is timing. */
export async function touchApiToken(id: string): Promise<void> {
  try {
    await enqueue(async () => {
      const all = await readAll();
      const row = all.find((r) => r.id === id);
      if (!row) return;
      row.lastUsedAt = new Date().toISOString();
      await writeJsonFile(storePath(), all);
    });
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
  return enqueue(async () => {
    const all = await readAll();
    const row = all.find((r) => r.id === id && r.businessId === businessId);
    if (!row) return false;
    row.revokedAt ??= new Date().toISOString();
    await writeJsonFile(storePath(), all);
    return true;
  });
}

export async function deleteAllApiTokensForTesting(): Promise<void> {
  await deleteJsonFile(storePath());
}

export { API_TOKEN_PREFIX };
