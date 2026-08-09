/**
 * Storage for every account-lifecycle token: team invitations, email
 * verification, and password reset.
 *
 * `schema.ts` (16 tables, 29 FKs, 74 indexes) is off limits to this build — no
 * column may be added to `users` and no migration may be generated. There is
 * nowhere in the existing schema to durably hold "a single-use, expiring,
 * hashed token for an email address", so this module owns one small table of
 * its own, created idempotently with raw DDL the first time it is touched
 * rather than through a drizzle migration. It is deliberately generic across
 * the three token kinds instead of three separate tables — same shape, same
 * lifecycle (issued, consumed once, or revoked, or it just expires).
 *
 * A future formal migration could fold this into `schema.ts` verbatim; see
 * `schemaChangesNeeded` in this build's report for the column-for-column
 * equivalent.
 *
 * Only the SHA-256 hash of a token ever reaches this table — see
 * `./tokens.ts`.
 *
 * Kept free of `server-only`, matching `@/lib/auth/store.ts`: nothing here
 * touches `next/headers`, so a CLI script or a unit test can import it too.
 */

import { sql } from "drizzle-orm";

import { db, type Database, type Transaction } from "@/db/client";

import { generateAccountToken, hashAccountToken, looksLikeAccountToken } from "./tokens";

type Db = Database | Transaction;

export type AccountTokenKind = "invite" | "verify_email" | "password_reset";

export interface AccountTokenRow {
  id: string;
  kind: AccountTokenKind;
  email: string;
  userId: string | null;
  /**
   * The tenant this token was issued for. Set on `invite` tokens (the
   * inviting owner's business — see `@/lib/invitations/actions.ts`) so an
   * invited user joins that exact business, never one of their own choosing.
   * Left `null` for `verify_email`/`password_reset`, which are already scoped
   * via `userId` -> `users.businessId`.
   */
  businessId: string | null;
  role: string | null;
  name: string | null;
  createdByUserId: string | null;
  expiresAt: Date;
  usedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
}

let ensured: Promise<void> | null = null;
const EMAIL_VERIFICATION_ROLLOUT_MARKER = "rollout:email-verification-v1";

/**
 * Idempotent bootstrap. Always runs on the top-level pool, never on a
 * transaction handle a caller might pass in — DDL committed by another
 * connection is visible to every other connection immediately, and running it
 * against `conn` would let a rolled-back transaction poison the cache with a
 * table that never actually got created.
 */
function ensureAccountTokensTable(): Promise<void> {
  ensured ??= (async () => {
    await db.execute(sql`
      create table if not exists account_tokens (
        id uuid primary key default gen_random_uuid(),
        token_hash text not null,
        kind text not null,
        email text not null,
        user_id uuid references users(id) on delete cascade,
        business_id uuid references businesses(id) on delete cascade,
        role text,
        name text,
        created_by_user_id uuid references users(id) on delete set null,
        expires_at timestamptz not null,
        used_at timestamptz,
        revoked_at timestamptz,
        created_at timestamptz not null default now()
      )
    `);
    // Additive, idempotent: this table predates `businesses` and is bootstrapped
    // with raw DDL rather than a drizzle migration, so an already-existing
    // install (this table created before this column existed) needs the column
    // added on top rather than relying on `create table if not exists` alone.
    await db.execute(
      sql`alter table account_tokens add column if not exists business_id uuid references businesses(id) on delete cascade`,
    );
    await db.execute(
      sql`create unique index if not exists account_tokens_token_hash_key on account_tokens (token_hash)`,
    );
    await db.execute(
      sql`create index if not exists account_tokens_email_kind_idx on account_tokens (lower(email), kind)`,
    );
    await db.execute(
      sql`create index if not exists account_tokens_user_id_idx on account_tokens (user_id)`,
    );
    // Scopes the pending-invitations list to one business without a table scan.
    await db.execute(
      sql`create index if not exists account_tokens_business_kind_idx on account_tokens (business_id, kind)`,
    );

    // Grandfather existing users exactly once. The marker and backfill share
    // one statement, so concurrent app processes cannot both run the rollout.
    // New signups call `prepareAccountTokenStore()` before inserting the user.
    await db.execute(sql`
      with rollout as (
        insert into account_tokens (token_hash, kind, email, expires_at, used_at)
        values (${EMAIL_VERIFICATION_ROLLOUT_MARKER}, 'verify_email', 'rollout@invalid', now(), now())
        on conflict (token_hash) do nothing
        returning 1
      )
      insert into account_tokens (token_hash, kind, email, user_id, expires_at, used_at)
      select 'grandfathered:' || u.id, 'verify_email', lower(u.email), u.id, now(), now()
      from users u cross join rollout
      where not exists (
        select 1 from account_tokens t
        where t.user_id = u.id
          and t.kind = 'verify_email'
          and lower(t.email) = lower(u.email)
          and t.used_at is not null
      )
      on conflict (token_hash) do nothing
    `);
  })().catch((error) => {
    ensured = null;
    throw error;
  });
  return ensured;
}

/** Initialize the token store and run any one-time rollout before creating a user. */
export function prepareAccountTokenStore(): Promise<void> {
  return ensureAccountTokensTable();
}

function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * True for a Postgres unique-constraint violation (SQLSTATE 23505), thrown by
 * an insert or update that lost a race against another request doing the
 * same thing — two invitation-acceptances of the same link, or two
 * confirmations of the same email-change, at once. drizzle-orm wraps the
 * driver's error as `DrizzleQueryError`, with the real `postgres` error (and
 * its `code`) on `.cause`, so both are checked.
 */
export function isUniqueViolation(error: unknown): boolean {
  const code =
    (error as { code?: string; cause?: { code?: string } } | null)?.code ??
    (error as { cause?: { code?: string } } | null)?.cause?.code;
  return code === "23505";
}

function toRow(record: Record<string, unknown>): AccountTokenRow {
  return {
    id: record.id as string,
    kind: record.kind as AccountTokenKind,
    email: record.email as string,
    userId: (record.user_id as string) ?? null,
    businessId: (record.business_id as string) ?? null,
    role: (record.role as string) ?? null,
    name: (record.name as string) ?? null,
    createdByUserId: (record.created_by_user_id as string) ?? null,
    expiresAt: new Date(record.expires_at as string),
    usedAt: record.used_at ? new Date(record.used_at as string) : null,
    revokedAt: record.revoked_at ? new Date(record.revoked_at as string) : null,
    createdAt: new Date(record.created_at as string),
  };
}

export interface CreateAccountTokenInput {
  kind: AccountTokenKind;
  email: string;
  ttlMs: number;
  userId?: string | null;
  /** The inviting owner's business, for `kind: "invite"` — see `AccountTokenRow.businessId`. */
  businessId?: string | null;
  role?: string | null;
  name?: string | null;
  createdByUserId?: string | null;
}

/** Mints a token, stores only its hash, and returns the plaintext once. */
export async function createAccountToken(
  input: CreateAccountTokenInput,
  conn: Db = db,
): Promise<{ token: string; row: AccountTokenRow }> {
  await ensureAccountTokensTable();

  const token = generateAccountToken();
  // `db.execute()`'s parameter path does not carry postgres.js's own Date
  // detection (that only kicks in inside its own tagged template), so a bare
  // Date here would bind as an invalid string. ISO text + a timestamptz column
  // round-trips exactly.
  const expiresAt = new Date(Date.now() + input.ttlMs).toISOString();

  const [record] = (await conn.execute(sql`
    insert into account_tokens (token_hash, kind, email, user_id, business_id, role, name, created_by_user_id, expires_at)
    values (
      ${hashAccountToken(token)}, ${input.kind}, ${normaliseEmail(input.email)}, ${input.userId ?? null},
      ${input.businessId ?? null}, ${input.role ?? null}, ${input.name ?? null}, ${input.createdByUserId ?? null}, ${expiresAt}
    )
    returning *
  `)) as unknown as Record<string, unknown>[];

  if (!record) throw new Error("The token could not be created.");
  return { token, row: toRow(record) };
}

/** A live, unconsumed, unrevoked, unexpired token by its plaintext value. */
export async function findActiveAccountToken(
  token: string,
  kind: AccountTokenKind,
  conn: Db = db,
): Promise<AccountTokenRow | null> {
  if (!looksLikeAccountToken(token)) return null;
  await ensureAccountTokensTable();

  const rows = (await conn.execute(sql`
    select * from account_tokens
    where token_hash = ${hashAccountToken(token)}
      and kind = ${kind}
      and used_at is null
      and revoked_at is null
      and expires_at > now()
    limit 1
  `)) as unknown as Record<string, unknown>[];

  const [record] = rows;
  return record ? toRow(record) : null;
}

export async function findAccountTokenById(
  id: string,
  conn: Db = db,
): Promise<AccountTokenRow | null> {
  await ensureAccountTokensTable();
  const rows = (await conn.execute(
    sql`select * from account_tokens where id = ${id} limit 1`,
  )) as unknown as Record<string, unknown>[];
  const [record] = rows;
  return record ? toRow(record) : null;
}

export async function consumeAccountToken(id: string, conn: Db = db): Promise<boolean> {
  await ensureAccountTokensTable();
  const rows = (await conn.execute(sql`
    update account_tokens
    set used_at = now()
    where id = ${id}
      and used_at is null
      and revoked_at is null
      and expires_at > now()
    returning id
  `)) as unknown as Record<string, unknown>[];
  return rows.length > 0;
}

export async function revokeAccountToken(id: string, conn: Db = db): Promise<void> {
  await ensureAccountTokensTable();
  await conn.execute(sql`update account_tokens set revoked_at = now() where id = ${id}`);
}

/** Revokes every currently-active token of `kind` for an address — used before
 * issuing a replacement, so an old invite/reset/verify link stops working the
 * moment a new one is sent. */
export async function revokeActiveAccountTokens(
  email: string,
  kind: AccountTokenKind,
  conn: Db = db,
): Promise<void> {
  await ensureAccountTokensTable();
  await conn.execute(sql`
    update account_tokens
    set revoked_at = now()
    where lower(email) = ${normaliseEmail(email)}
      and kind = ${kind}
      and used_at is null
      and revoked_at is null
  `);
}

/** Most recent issue time for an address + kind, for resend throttling. */
export async function latestAccountTokenIssuedAt(
  email: string,
  kind: AccountTokenKind,
  conn: Db = db,
): Promise<Date | null> {
  await ensureAccountTokensTable();
  const rows = (await conn.execute(sql`
    select created_at from account_tokens
    where lower(email) = ${normaliseEmail(email)} and kind = ${kind} and revoked_at is null
    order by created_at desc
    limit 1
  `)) as unknown as Record<string, unknown>[];
  const [record] = rows;
  return record ? new Date(record.created_at as string) : null;
}

/** True when `email` has a *used* verification token matching it exactly —
 * the derived "is this address verified" fact, with no column of its own. A
 * changed email has no such row yet, so it reads as unverified until the new
 * address is confirmed. */
export async function isEmailVerified(
  userId: string,
  email: string,
  conn: Db = db,
): Promise<boolean> {
  await ensureAccountTokensTable();
  const rows = (await conn.execute(sql`
    select 1 from account_tokens
    where user_id = ${userId}
      and kind = 'verify_email'
      and lower(email) = ${normaliseEmail(email)}
      and used_at is not null
    limit 1
  `)) as unknown as Record<string, unknown>[];
  return rows.length > 0;
}

/**
 * Record `email` as proven-controlled by `userId`, without ever putting a live
 * token on the wire: the row is inserted already-consumed (`used_at = now()`,
 * expired, and with a token hash no real token can produce), because
 * `isEmailVerified` reads *consumed* rows and nothing else.
 *
 * The caller is asserting the person already proved control by some other
 * token-based route — accepting an emailed invitation is the case that exists
 * — so re-mailing them a verification link would ask them to prove the same
 * thing twice. Idempotent: a second call for an address that already reads as
 * verified does nothing.
 */
export async function markEmailVerified(
  userId: string,
  email: string,
  conn: Db = db,
): Promise<void> {
  await ensureAccountTokensTable();
  if (await isEmailVerified(userId, email, conn)) return;

  const now = new Date().toISOString();
  await conn.execute(sql`
    insert into account_tokens (token_hash, kind, email, user_id, expires_at, used_at)
    values (
      ${`verified:${crypto.randomUUID()}`}, 'verify_email', ${normaliseEmail(email)},
      ${userId}, ${now}, ${now}
    )
  `);
}

export interface PendingInvitationRow {
  id: string;
  email: string;
  role: string;
  name: string | null;
  createdByUserId: string | null;
  createdAt: Date;
  expiresAt: Date;
}

/**
 * Every invitation still open (not accepted, not revoked, not expired) for one
 * business. Always scoped — there is no "every business's invitations" caller.
 */
export async function listPendingInvitationTokens(
  businessId: string,
  conn: Db = db,
): Promise<PendingInvitationRow[]> {
  await ensureAccountTokensTable();
  const rows = (await conn.execute(sql`
    select id, email, role, name, created_by_user_id, created_at, expires_at
    from account_tokens
    where kind = 'invite' and business_id = ${businessId}
      and used_at is null and revoked_at is null and expires_at > now()
    order by created_at desc
  `)) as unknown as Record<string, unknown>[];

  return rows.map((record) => ({
    id: record.id as string,
    email: record.email as string,
    role: record.role as string,
    name: (record.name as string) ?? null,
    createdByUserId: (record.created_by_user_id as string) ?? null,
    createdAt: new Date(record.created_at as string),
    expiresAt: new Date(record.expires_at as string),
  }));
}
